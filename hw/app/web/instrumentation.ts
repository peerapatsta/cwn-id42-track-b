// B14b: เริ่ม Dispatcher ตอนเซิร์ฟเวอร์ขึ้น (เดิมไม่มีที่ใดเรียก startDispatcher → รายการค้าง QUEUED ตลอด)
//
// ต้อง configureDispatcher({ loadInput }) ก่อน startDispatcher() เสมอ:
// ไม่งั้น hooks.loadInput เป็น undefined → AiInput.imageStats ไม่ถูกส่ง →
// computeStatus("B", answer, undefined) โยน Error("track B requires image stats") →
// ทุกรายการของแทร็ก B ลองซ้ำ 3 ครั้งแล้วเป็น ERROR
export async function register() {
  if (process.env.NEXT_RUNTIME === "nodejs") {
    const { configureDispatcher, startDispatcher } = await import("./lib/dispatcher");
    const { loadInput } = await import("./lib/ai-input");
    configureDispatcher({ loadInput });
    startDispatcher();
  }
}
