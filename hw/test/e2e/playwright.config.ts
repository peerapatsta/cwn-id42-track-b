// Config ของระยะ D4 (รันชุด Test Case ตาม TEST-PLAN.md) — แยกจาก hw/app/tests/playwright.config.ts
// บันทึกวิดีโอทุกเคสเพื่อแปลงเป็น GIF ที่ hw/evidence/gif/TC-*.gif
import { defineConfig } from "@playwright/test";

export default defineConfig({
  testDir: __dirname,
  testMatch: new RegExp(process.env.TC_MATCH || "tc\\.spec\\.ts"),
  timeout: 600_000,
  workers: 1,              // ทุกเคสใช้ /api/test/reset ร่วมกัน ต้องรันทีละเคส
  fullyParallel: false,
  retries: 0,
  reporter: [["list"], ["json", { outputFile: process.env.TC_JSON || "tc-results.json" }]],
  outputDir: process.env.TC_OUT || "test-results",
  use: {
    baseURL: process.env.BASE_URL || "http://127.0.0.1:3452",
    video: { mode: "on", size: { width: 800, height: 560 } },
    viewport: { width: 1000, height: 700 },
    actionTimeout: 60_000,
    navigationTimeout: 60_000,
  },
});
