import { Metadata } from "next";
import { AdminNavbar } from "../../components/admin/AdminNavbar";
import { Footer } from "../../components/Footer";
import { auth } from "@clerk/nextjs/server";
import { currentClerkUser } from "@/lib/current-clerk-user";
import { redirect } from "next/navigation";
import {
  getUserTypeFromMetadata,
  isStaffLikeUserType,
} from "@/lib/user-types";
import { DashboardMotionFrame } from "@/components/motion/DashboardMotionFrame";
import { AdminContent } from "@/components/admin/AdminContent";
import { StaffAccessProvider } from "@/components/admin/StaffAccessProvider";
import { staffGrantsFromMetadata, staffLevelFromMetadata } from "@/lib/staff-access-server";

export const metadata: Metadata = {
  title: "Administration | Roogo",
  description: "Tableau de bord administratif Roogo",
};

export const dynamic = "force-dynamic";

export default async function AdminLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  const { userId } = await auth();

  if (!userId) {
    redirect("/connexion");
  }

  // Double check user metadata for staff role
  const user = await currentClerkUser();
  const userType = getUserTypeFromMetadata(user?.publicMetadata);

  if (!isStaffLikeUserType(userType)) {
    redirect("/");
  }

  const level = staffLevelFromMetadata(user?.publicMetadata);
  const grants = staffGrantsFromMetadata(user?.publicMetadata);

  return (
    <StaffAccessProvider level={level} grants={grants}>
      <div className="min-h-screen flex flex-col bg-neutral-50/50">
        <AdminNavbar />
        <AdminContent>
          <DashboardMotionFrame>{children}</DashboardMotionFrame>
        </AdminContent>
        <Footer />
      </div>
    </StaffAccessProvider>
  );
}
