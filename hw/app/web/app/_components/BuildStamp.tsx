// APP-SPEC ข้อ 8: build-stamp แสดง STUDENT_TAG · AI_MODE · short commit · เวลา UTC ของเซิร์ฟเวอร์
// โหมด gpu เพิ่ม instance id ของ Vast.ai
export default function BuildStamp() {
  const tag = process.env.STUDENT_TAG ?? "";
  const mode = process.env.AI_MODE ?? "mock";
  const commit = (process.env.GIT_COMMIT ?? "dev").slice(0, 7);
  const utc = new Date().toISOString().replace("T", " ").slice(0, 19) + "Z";
  const inst = process.env.VAST_INSTANCE_ID ?? "";
  const parts = [tag, mode, commit, utc];
  if (mode === "gpu" && inst) parts.push(`vast:${inst}`);
  return (
    <footer data-testid="build-stamp" style={{ marginTop: 32, fontSize: 12, color: "#555" }}>
      {parts.join(" · ")}
    </footer>
  );
}
