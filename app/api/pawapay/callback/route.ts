import { NextResponse } from "next/server";
import { getSupabaseClient } from "@/lib/user-sync";
import { notifyUserWithTemplate } from "@/lib/push-notifications";
import type { NotificationCopyKey } from "@/lib/notification-copy";
import { unescapeText } from "@/lib/text-sanitize";
import { captureServerEvent } from "@/lib/posthog-server";
import {
  creditOwnerEarningForSchedule,
  updateOwnerPayoutFromPawaPayStatus,
} from "@/lib/owner-wallet";
import { notifyOwnerRentReceivedForSchedule } from "@/lib/rent-notifications";
import { updateDepositRefundFromPawaPayStatus } from "@/lib/pawapay-payouts";
import {
  finalizeDailyBookingAfterPayment,
  isBlockedDailyFinalize,
} from "@/lib/daily-bookings";
import { handleVisit3dDepositCallback } from "@/lib/visit3d-callback";
import {
  extractPaymentFailure,
  extractPaymentPayerPhone,
  shouldApplyPaymentStatus,
} from "@/lib/payment-failures";
import { confirmPawaPayCallback } from "@/lib/pawapay-callback-check";
import { queuePaymentFailureNotification } from "@/lib/payment-failure-notifications";
import {
  finalizeMonthlyPropertyLock,
  isMonthlyProperty,
} from "@/lib/property-lock-finalization";

// PawaPay addresses. They only filter noise: what a callback says is checked
// with PawaPay before it is believed.
const PAWAPAY_IPS = [
  "18.192.208.15", // Production
  "18.195.113.136", // Production
  "3.72.212.107", // Production
  "54.73.125.42", // Production
  "54.155.38.214", // Production
  "54.73.130.113", // Production
];

export async function POST(req: Request) {
  const requestId = crypto.randomUUID().slice(0, 8);
  const log = (step: string, data: Record<string, unknown> = {}) => {
    console.log(
      JSON.stringify({
        route: "POST /api/pawapay/callback",
        requestId,
        step,
        ...data,
        timestamp: new Date().toISOString(),
      }),
    );
  };

  try {
    // 0. IP Whitelisting
    const forwardedFor = req.headers.get("x-forwarded-for");
    const clientIp = forwardedFor ? forwardedFor.split(",")[0].trim() : null;

    log("callback-received", {
      clientIp,
      forwardedFor,
      nodeEnv: process.env.NODE_ENV,
    });

    if (process.env.NODE_ENV === "production") {
      if (!clientIp || !PAWAPAY_IPS.includes(clientIp)) {
        log("ip-blocked", { clientIp, allowedIPs: PAWAPAY_IPS });
        return NextResponse.json({ error: "Unauthorized IP" }, { status: 403 });
      }
    }

    // 1. Parse Body
    const body = await req.json();
    const claimed = Array.isArray(body) ? body[0] : body;
    if (!claimed || typeof claimed !== "object") {
      return NextResponse.json({ error: "Invalid payload" }, { status: 400 });
    }

    const transactionId =
      claimed.depositId || claimed.payoutId || claimed.refundId;

    log("callback-parsed", {
      transactionId,
      claimedStatus: claimed.status,
      idType: claimed.depositId
        ? "deposit"
        : claimed.payoutId
          ? "payout"
          : claimed.refundId
            ? "refund"
            : "unknown",
      bodyKeys: Object.keys(claimed),
    });

    if (!transactionId || !claimed.status) {
      log("invalid-payload", { transactionId, claimedStatus: claimed.status });
      return NextResponse.json({ error: "Invalid payload" }, { status: 400 });
    }

    // Refund callbacks carry no deposit or payout of ours to update.
    if (!claimed.depositId && !claimed.payoutId) {
      log("refund-acknowledged", { refundId: transactionId });
      return NextResponse.json({ received: true });
    }

    // 1b. Ask PawaPay, with our own key, what really happened. The callback is
    // only a hint that something changed.
    const check = await confirmPawaPayCallback(
      claimed.depositId ? "deposit" : "payout",
      transactionId,
    );
    if (check.outcome === "unavailable") {
      log("callback-check-unavailable", { transactionId, reason: check.reason });
      return NextResponse.json(
        { error: "Unable to confirm with PawaPay; retry callback" },
        { status: 503 },
      );
    }
    if (check.outcome === "unknown") {
      log("callback-not-ours", { transactionId, claimedStatus: claimed.status });
      return NextResponse.json({ error: "Unknown payment" }, { status: 404 });
    }
    const { status, data } = check;
    const failureReason = data.failureReason;
    if (status !== claimed.status) {
      log("callback-status-corrected", {
        transactionId,
        claimedStatus: claimed.status,
        status,
      });
    }

    if (claimed.payoutId && !claimed.depositId) {
      try {
        const updateResult = await updateOwnerPayoutFromPawaPayStatus(
          transactionId,
          status,
          data,
          failureReason,
        );
        if (updateResult.updated) {
          log("owner-payout-updated", {
            payoutId: transactionId,
            pawaPayStatus: status,
            mappedStatus: updateResult.status,
          });
          return NextResponse.json({
            received: true,
            payoutUpdated: true,
          });
        }

        // Fall back to deposit_refunds — journalier caution refunds share the
        // PawaPay payout pipeline but live in their own table.
        const refundResult = await updateDepositRefundFromPawaPayStatus(
          transactionId,
          status,
          data,
          failureReason,
        );
        log("deposit-refund-updated", {
          payoutId: transactionId,
          pawaPayStatus: status,
          mappedStatus: refundResult.status,
          updated: refundResult.updated,
          holdId: refundResult.holdId,
        });

        return NextResponse.json({
          received: true,
          payoutUpdated: false,
          refundUpdated: refundResult.updated,
        });
      } catch (payoutError) {
        log("owner-payout-update-failed", {
          payoutId: transactionId,
          error: String(payoutError),
        });
        return NextResponse.json(
          { error: "Payout update failed" },
          { status: 500 },
        );
      }
    }

    const resolveWebProvider = (callbackPayload: unknown): string | null => {
      if (!callbackPayload || typeof callbackPayload !== "object") return null;
      const payload = callbackPayload as Record<string, unknown>;

      const directProvider =
        typeof payload.provider === "string" ? payload.provider : null;
      const directCorrespondent =
        typeof payload.correspondent === "string"
          ? payload.correspondent
          : null;

      const payer =
        payload.payer && typeof payload.payer === "object"
          ? (payload.payer as Record<string, unknown>)
          : null;
      const accountDetails =
        payer?.accountDetails && typeof payer.accountDetails === "object"
          ? (payer.accountDetails as Record<string, unknown>)
          : null;
      const nestedProvider =
        typeof accountDetails?.provider === "string"
          ? accountDetails.provider
          : null;

      const providerHint =
        `${directProvider || ""} ${directCorrespondent || ""} ${nestedProvider || ""}`.toUpperCase();
      if (providerHint.includes("ORANGE")) return "web_orange";
      if (providerHint.includes("MOOV")) return "web_moov";
      return null;
    };

    // 2. Map Status
    let dbStatus = "pending";
    if (status === "COMPLETED") dbStatus = "completed";
    if (status === "ACCEPTED") dbStatus = "pending"; // ACCEPTED = queued, not confirmed
    if (status === "FAILED" || status === "CANCELLED" || status === "REJECTED")
      dbStatus = "failed";
    if (status === "REFUNDED") dbStatus = "refunded";
    if (status === "SUBMITTED") dbStatus = "submitted";

    log("status-mapped", {
      transactionId,
      pawaPayStatus: status,
      mappedDbStatus: dbStatus,
    });

    // 3. Update Supabase
    const supabase = getSupabaseClient();

    // Fetch the transaction first
    const { data: transaction, error: fetchError } = await supabase
      .from("transactions")
      .select("*")
      .eq("deposit_id", transactionId)
      .single();

    // PGRST116 = zero rows (a genuine miss). Any other error is a transient
    // DB failure: return 500 so PawaPay retries instead of dropping the event.
    if (fetchError && fetchError.code !== "PGRST116") {
      log("transaction-fetch-error", {
        transactionId,
        error: String(fetchError),
        code: fetchError.code,
      });
      return NextResponse.json({ error: "DB fetch failed" }, { status: 500 });
    }

    if (!transaction) {
      // Not a rent/listing transaction — try Visites 3D bookings, which share
      // this PawaPay account. Deposit IDs are unique in both tables.
      const visit3d = await handleVisit3dDepositCallback(
        transactionId,
        status,
        data,
      );
      if (visit3d.dbError) {
        // The bookings lookup itself failed — don't ack as "not found" or
        // PawaPay will never retry a possibly-real booking callback.
        log("visit3d-fetch-error", { transactionId, error: visit3d.dbError });
        return NextResponse.json({ error: "DB fetch failed" }, { status: 500 });
      }
      if (visit3d.handled) {
        log("visit3d-booking-updated", {
          transactionId,
          pawaPayStatus: status,
          bookingId: visit3d.bookingId,
          error: visit3d.error || null,
        });
        if (visit3d.error) {
          return NextResponse.json(
            { error: "Booking update failed" },
            { status: 500 },
          );
        }
        return NextResponse.json({ received: true, visit3d: true });
      }

      log("transaction-not-found", {
        transactionId,
        fetchError: String(fetchError),
        pawaPayStatus: status,
        failureReason: failureReason ? JSON.stringify(failureReason) : null,
      });

      // Still return 200 OK to PawaPay to acknowledge receipt
      // Even if we can't find the transaction, we don't want PawaPay to retry
      return NextResponse.json(
        {
          received: true,
          warning: "Transaction not found in database",
        },
        { status: 200 },
      );
    }

    log("transaction-found", {
      transactionId,
      previousStatus: transaction.status,
      type: transaction.type,
      propertyId: transaction.property_id,
      userId: transaction.user_id,
    });

    const failure = extractPaymentFailure(data);
    const payerPhone =
      extractPaymentPayerPhone(data) ?? transaction.payer_phone ?? null;

    const inferredProvider = resolveWebProvider(data);

    if (!shouldApplyPaymentStatus(transaction.status, dbStatus)) {
      log("terminal-status-ignored", {
        transactionId,
        previousStatus: transaction.status,
        ignoredStatus: dbStatus,
      });
      // A later delivery can safely re-drive a previously failed notification
      // after its lease expires. The dispatcher still deduplicates successful
      // sends by deposit ID.
      if (transaction.status === "failed") {
        await queuePaymentFailureNotification({
          depositId: transactionId,
          failureCode: transaction.failure_code || failure.code,
          payerPhone,
          userId: transaction.user_id,
          transactionId: transaction.id,
          transactionType: transaction.type,
          propertyId: transaction.property_id,
        });
      }
      return NextResponse.json({ received: true, statusIgnored: true });
    }

    let updated: { id: string }[] | null = null;
    let updateError: unknown = null;
    try {
      const atomicMonthlyLock =
        dbStatus === "completed" &&
        transaction.type === "property_lock" &&
        (await isMonthlyProperty(transaction.property_id));

      if (atomicMonthlyLock) {
        const completion = await finalizeMonthlyPropertyLock(
          transactionId,
          data,
        );
        updated = completion.transitioned ? [{ id: transaction.id }] : [];
        if (completion.paymentStatus === "completed") {
          const { error: enrichmentError } = await supabase
            .from("transactions")
            .update({
              provider: inferredProvider || transaction.provider,
              payer_phone: payerPhone,
            })
            .eq("id", transaction.id)
            .eq("status", "completed");
          if (enrichmentError) {
            log("completed-lock-enrichment-failed", {
              transactionId,
              error: String(enrichmentError),
            });
          }
        }
      } else {
        const update = await supabase
          .from("transactions")
          .update({
            status: dbStatus,
            provider: inferredProvider || transaction.provider,
            payer_phone: payerPhone,
            failure_code: dbStatus === "failed" ? failure.code : null,
            failure_reason:
              dbStatus === "failed" ? failure.providerMessage : null,
            metadata: { ...(transaction.metadata || {}), ...data },
            updated_at: new Date().toISOString(),
          })
          .eq("deposit_id", transactionId)
          .eq("status", transaction.status)
          .select("id");
        updated = update.data;
        updateError = update.error;
      }
    } catch (error) {
      updateError = error;
    }

    if (updateError) {
      log("db-update-failed", { transactionId, error: String(updateError) });
      return NextResponse.json(
        { error: "Database update failed" },
        { status: 500 },
      );
    }

    if (!updated?.length) {
      log("status-update-raced", {
        transactionId,
        previousStatus: transaction.status,
        attemptedStatus: dbStatus,
      });
      // A lost compare-and-set is not necessarily a duplicate: a poll may have
      // advanced pending -> submitted while this terminal callback was in flight.
      // Only acknowledge after checking the winner; otherwise ask PawaPay to retry.
      const { data: current, error: reloadError } = await supabase
        .from("transactions")
        .select("*")
        .eq("deposit_id", transactionId)
        .single();
      if (
        reloadError ||
        !current ||
        (current.status !== dbStatus &&
          shouldApplyPaymentStatus(current.status, dbStatus))
      ) {
        log("status-update-retry-required", {
          transactionId,
          currentStatus: current?.status ?? null,
          attemptedStatus: dbStatus,
          reloadFailed: Boolean(reloadError),
        });
        return NextResponse.json(
          { error: "Payment update unresolved; retry callback" },
          { status: 503 },
        );
      }
      if (current.status === "failed") {
        await queuePaymentFailureNotification({
          depositId: transactionId,
          failureCode: current.failure_code || failure.code,
          payerPhone: current.payer_phone || payerPhone,
          userId: current.user_id,
          transactionId: current.id,
          transactionType: current.type,
          propertyId: current.property_id,
        });
      }
      return NextResponse.json({ received: true, statusIgnored: true });
    }

    log("db-updated", { transactionId, newStatus: dbStatus });

    if (dbStatus === "failed") {
      const metadata =
        transaction.metadata && typeof transaction.metadata === "object"
          ? (transaction.metadata as Record<string, unknown>)
          : {};
      const dailyBookingRequestId =
        typeof metadata.dailyBookingRequestId === "string"
          ? metadata.dailyBookingRequestId
          : null;
      if (dailyBookingRequestId) {
        await supabase
          .from("daily_booking_requests")
          .update({
            status: "approved_awaiting_payment",
            transaction_id: null,
          })
          .eq("id", dailyBookingRequestId)
          .eq("transaction_id", transaction.id);
      }
    }

    // 4. Handle Post-Payment Logic
    if (dbStatus === "completed") {
      if (transaction.status !== "completed") {
        await captureServerEvent(
          transaction.user_id || transactionId,
          "payment_completed",
          {
            deposit_id: transactionId,
            amount: transaction.amount || 0,
            currency: transaction.currency || "XOF",
            transaction_type: transaction.type || "unknown",
            provider: transaction.provider || "unknown",
            property_id: transaction.property_id || null,
            source: "pawapay_callback",
          },
        );
      }

      let notificationCopyKey: NotificationCopyKey =
        "payments.genericCompleted";
      let notificationParams: Record<string, string | number> = {};
      let suppressPaymentNotification = false;
      const getPropertyLabel = async (propertyId: string) => {
        const { data: property } = await supabase
          .from("properties")
          .select("quartier, address")
          .eq("id", propertyId)
          .single();

        if (!property) return null;
        const raw = property.quartier || property.address || null;
        return raw ? unescapeText(raw) : null;
      };

      if (transaction.type === "property_lock") {
        const propertyId = transaction.property_id;

        if (propertyId) {
          log("post-payment-lock", { transactionId, propertyId });
          const propertyLabel = await getPropertyLabel(propertyId);
          const { data: propertyRecord } = await supabase
            .from("properties")
            .select("period")
            .eq("id", propertyId)
            .maybeSingle();

          let dailyFinalizeBlocked = false;
          if (propertyRecord?.period === "day") {
            log("post-payment-daily-booking-success", {
              transactionId,
              propertyId,
            });
            const finalizeResult = await finalizeDailyBookingAfterPayment(
              transaction.id,
            );
            dailyFinalizeBlocked = isBlockedDailyFinalize(finalizeResult);
            if (dailyFinalizeBlocked) {
              log("post-payment-daily-booking-unconfirmed", {
                transactionId,
                propertyId,
                reason: finalizeResult.reason,
              });
            }
          }

          if (propertyLabel) {
            notificationCopyKey =
              propertyRecord?.period === "day"
                ? "payments.stayReserved"
                : "payments.propertyReserved";
            notificationParams = { propertyLabel };
          }
          // A late payment for a room re-sold in the meantime must never be
          // announced as a reserved stay; finalize already sent the renter
          // the needs-support notification and opened a support issue.
          if (dailyFinalizeBlocked) {
            suppressPaymentNotification = true;
          }
        }
      } else if (transaction.type === "boost") {
        const propertyId = transaction.property_id;
        if (propertyId) {
          const expiresAt = new Date();
          expiresAt.setDate(expiresAt.getDate() + 7); // Boost for 7 days

          log("post-payment-boost", {
            transactionId,
            propertyId,
            expiresAt: expiresAt.toISOString(),
          });
          const propertyLabel = await getPropertyLabel(propertyId);

          const { error: boostError } = await supabase
            .from("properties")
            .update({
              is_boosted: true,
              boost_expires_at: expiresAt.toISOString(),
            })
            .eq("id", propertyId);

          if (boostError) {
            log("post-payment-boost-failed", {
              transactionId,
              propertyId,
              error: String(boostError),
            });
          } else {
            log("post-payment-boost-success", { transactionId, propertyId });
          }

          if (propertyLabel) {
            notificationCopyKey = "payments.boostActivated";
            notificationParams = { propertyLabel };
          }
        }
      } else if (transaction.type === "rent_payment" && transaction.metadata) {
        const meta = transaction.metadata as Record<string, unknown>;
        const scheduleId = meta.scheduleId as string | undefined;

        if (scheduleId) {
          const { error: scheduleUpdateError } = await supabase
            .from("rent_schedules")
            .update({
              status: "paid",
              transaction_id: transaction.id,
              paid_at: new Date().toISOString(),
            })
            .eq("id", scheduleId);

          if (scheduleUpdateError) {
            log("post-payment-rent-schedule-update-failed", {
              transactionId,
              scheduleId,
              error: String(scheduleUpdateError),
            });
          } else {
            log("post-payment-rent-schedule-update-success", {
              transactionId,
              scheduleId,
            });
            await creditOwnerEarningForSchedule(scheduleId);
            await notifyOwnerRentReceivedForSchedule(scheduleId);
          }
        }

        notificationCopyKey = "payments.renterRentPaid";
      } else if (
        transaction.type === "listing" ||
        transaction.type === "listing_submission"
      ) {
        notificationCopyKey = "payments.listingSubmitted";
      }

      // Send payment confirmation notification
      if (transaction.user_id && !suppressPaymentNotification) {
        log("sending-payment-notification", {
          userId: transaction.user_id,
          transactionId,
          type: transaction.type,
        });

        await notifyUserWithTemplate(
          transaction.user_id,
          "payments",
          notificationCopyKey,
          notificationParams,
          {
            type: "payment_completed",
            transactionId: transaction.id,
            depositId: transactionId,
            transactionType: transaction.type,
            amount: transaction.amount,
          },
        );
      }
    }

    if (dbStatus === "failed" && transaction.status !== "failed") {
      await captureServerEvent(
        transaction.user_id || transactionId,
        "payment_failed",
        {
          deposit_id: transactionId,
          amount: transaction.amount || 0,
          currency: transaction.currency || "XOF",
          transaction_type: transaction.type || "unknown",
          provider: transaction.provider || "unknown",
          property_id: transaction.property_id || null,
          failure_reason: failure.providerMessage || "Payment failed",
          source: "pawapay_callback",
        },
      );
    }

    if (dbStatus === "failed") {
      await queuePaymentFailureNotification({
        depositId: transactionId,
        failureCode: failure.code,
        payerPhone,
        userId: transaction.user_id,
        transactionId: transaction.id,
        transactionType: transaction.type,
        propertyId: transaction.property_id,
      });
    }

    log("callback-complete", { transactionId, finalStatus: dbStatus });

    return NextResponse.json({ received: true });
  } catch (error: unknown) {
    log("unhandled-error", {
      error: String(error),
      stack: error instanceof Error ? error.stack : undefined,
    });
    return NextResponse.json({ error: "Callback failed" }, { status: 500 });
  }
}
