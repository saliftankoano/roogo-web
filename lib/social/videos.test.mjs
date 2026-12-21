import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  bestFormat,
  biggestDrop,
  formatFromCadence,
  formatStats,
  hookFromCurve,
  inPeriod,
  missingLabel,
  normalizeCurve,
  permalinkId,
  parseFacebookRetention,
  parseYouTubeRetention,
  shortCount,
  subjectOf,
  suggestFormat,
  topVideos,
  watchShare,
} from "./videos.ts";

describe("social videos: format and subject", () => {
  it("takes the format from the Studio step", () => {
    assert.equal(formatFromCadence("walkthrough"), "visite_pov");
    assert.equal(formatFromCadence("ambiance_3d"), "visite_3d");
    assert.equal(formatFromCadence(null, "carousel"), "carrousel");
    assert.equal(formatFromCadence(null, "video"), null);
  });
  it("suggests a format only from clear words, else « autre »", () => {
    assert.equal(suggestFormat("On cherche une boutique à Karpala, urgent !"), "appel_proprietaires");
    assert.equal(suggestFormat("Faites la visite 3D du restaurant"), "visite_3d");
    assert.equal(suggestFormat("Le saviez-vous ? Comment éviter les arnaques au loyer"), "educatif");
    assert.equal(suggestFormat("Villa 4 chambres à louer à Balkuy, 150 000 FCFA"), "visite_pov");
    assert.equal(suggestFormat("Quand ton tonton refuse de payer la caution"), "sketch");
    assert.equal(suggestFormat("Bonne fête à tous"), "autre");
    assert.equal(suggestFormat("Bonne fête", "carrousel"), "carrousel");
  });
  it("reads the post id inside its link", () => {
    assert.equal(permalinkId("https://www.facebook.com/reel/1705838784288968/"), "1705838784288968");
    assert.equal(permalinkId("https://www.tiktok.com/@roogo.226/video/7714707271200115988"), "7714707271200115988");
    assert.equal(permalinkId("https://youtube.com/shorts/U2y3zt7UIpo"), "U2y3zt7UIpo");
    assert.equal(permalinkId(null), null);
  });
  it("keeps one readable line without hashtags, links or phone numbers", () => {
    assert.equal(subjectOf("Villa 4 chambres à Balkuy. Appelez le 70 00 00 00 #Roogo https://roogobf.com"), "Villa 4 chambres à Balkuy.");
    assert.ok(subjectOf("a".repeat(200)).length <= 90);
    assert.equal(subjectOf("📍Vos clients ne trouvent pas votre boutique ? 🏡✨"), "Vos clients ne trouvent pas votre boutique ?");
  });
});

describe("social videos: curves", () => {
  const curve = [[0, 1], [0.1, 0.6], [0.5, 0.5], [0.6, 0.2], [1, 0.1]];
  it("reads the hook at 3 seconds", () => {
    assert.equal(hookFromCurve(curve, 30), 0.6);
    assert.equal(hookFromCurve(curve, 60), 0.8);
    assert.equal(hookFromCurve(curve, 3), null);
    assert.equal(hookFromCurve(null, 30), null);
  });
  it("finds the biggest drop anywhere on the curve", () => {
    assert.deepEqual(biggestDrop(curve), { at: 0.1, lost: 0.4 });
    assert.deepEqual(biggestDrop([[0, 1], [0.5, 0.8], [0.6, 0.3], [1, 0.25]]), { at: 0.6, lost: 0.5 });
    assert.equal(biggestDrop(null), null);
  });
  it("reads the share watched as average watch time over length, at most 100 %", () => {
    assert.equal(watchShare(5.9, 40.52), 0.1456);
    assert.equal(watchShare(18, 15), 1);
    assert.equal(watchShare(null, 30), null);
    assert.equal(watchShare(10, null), null);
  });
  it("parses Facebook (fractions or percent) and YouTube curves", () => {
    const fb = parseFacebookRetention({ 0: 1, 1: 0.8, 2: 0.5, 4: 0.25 });
    assert.deepEqual(fb, [[0, 1], [0.25, 0.8], [0.5, 0.5], [1, 0.25]]);
    assert.deepEqual(parseFacebookRetention({ 0: 100, 1: 50, 2: 20 }), [[0, 1], [0.5, 0.5], [1, 0.2]]);
    assert.equal(parseFacebookRetention({ 0: 1 }), null);
    const yt = parseYouTubeRetention([{ name: "elapsedVideoTimeRatio" }, { name: "audienceWatchRatio" }], [[0.01, 1.4], [0.5, 0.6], [1, 0.3]]);
    assert.deepEqual(yt, [[0.01, 1], [0.5, 0.6], [1, 0.3]]);
    assert.equal(normalizeCurve([[0, 1]]), null);
  });
});

describe("social videos: rankings", () => {
  const v = (format, views, watchShare = null, postedAt = "2026-12-01T00:00:00Z") => ({ format, views, watchShare, avgWatchSeconds: null, postedAt });
  it("top 10 by views, or by share watched with unknown shares last", () => {
    const list = [v("sketch", 10, 0.2), v("sketch", 50, null), v("educatif", 30, 0.7)];
    assert.deepEqual(topVideos(list).map((x) => x.views), [50, 30, 10]);
    assert.deepEqual(topVideos(list, "share").map((x) => x.views), [30, 10, 50]);
  });
  it("ranks a format only from 3 videos, never « autre »", () => {
    const list = [v("sketch", 100, 0.6), v("sketch", 200, 0.7), v("sketch", 300), v("visite_pov", 900), v("autre", 5000), v("autre", 1), v("autre", 1)];
    const stats = formatStats(list);
    assert.equal(stats[0].format, "sketch");
    assert.equal(stats[0].avgViews, 200);
    assert.equal(stats[0].avgShare, 0.65);
    assert.equal(stats.find((s) => s.format === "visite_pov").ranked, false);
    assert.equal(stats.find((s) => s.format === "autre").ranked, false);
    assert.equal(bestFormat(list).format, "sketch");
    assert.equal(bestFormat([v("sketch", 1)]), null);
  });
  it("filters by post date", () => {
    const now = new Date("2026-12-06T12:00:00Z");
    const list = [v("sketch", 1, null, "2026-12-01T00:00:00Z"), v("sketch", 2, null, "2026-09-01T00:00:00Z")];
    assert.equal(inPeriod(list, "30j", now).length, 1);
    assert.equal(inPeriod(list, "tout", now).length, 2);
  });
  it("says « non fourni » instead of a zero", () => {
    assert.equal(missingLabel("tiktok", "share"), "non fourni par TikTok");
    assert.equal(missingLabel("instagram", "curve"), "non fourni par Instagram");
    assert.equal(missingLabel("instagram", "share"), "pas encore lu");
    assert.equal(missingLabel("facebook", "watch"), "pas encore lu");
    assert.equal(shortCount(48_200), "48,2 k");
    assert.equal(shortCount(null), "–");
  });
});
