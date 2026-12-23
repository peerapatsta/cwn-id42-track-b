/** @type {import('next').NextConfig} */
const nextConfig = {
  // standalone = คัดลอกเฉพาะไฟล์ที่ใช้จริงลง image ชั้นรัน ทำให้ build เสร็จเร็วและ image เล็ก
  output: "standalone",
  eslint: { ignoreDuringBuilds: true },
  typescript: { ignoreBuildErrors: false },
};
module.exports = nextConfig;
