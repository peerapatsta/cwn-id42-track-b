import { defineConfig } from "@playwright/test";

export default defineConfig({
  testDir: ".",
  testMatch: /.*\.spec\.ts/,
  timeout: 180_000,
  workers: 1,            // ทุกเคสใช้ reset ระบบร่วมกัน ต้องรันทีละเคส
  fullyParallel: false,
  retries: 0,
  reporter: [["list"]],
  use: {
    baseURL: process.env.BASE_URL || "http://127.0.0.1:3430",
    extraHTTPHeaders: {},
  },
});
