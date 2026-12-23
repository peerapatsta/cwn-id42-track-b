// B14b: เริ่ม Dispatcher ตอนเซิร์ฟเวอร์ขึ้น (เดิมไม่มีที่ใดเรียก startDispatcher → รายการค้าง QUEUED ตลอด)
export async function register() {
  if (process.env.NEXT_RUNTIME === "nodejs") {
    const { startDispatcher } = await import("./lib/dispatcher");
    startDispatcher();
  }
}
