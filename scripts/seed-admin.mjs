import fs from "node:fs";
import path from "node:path";
import bcrypt from "bcryptjs";
import mongoose from "mongoose";

function loadEnvLocal() {
  const envPath = path.resolve(process.cwd(), ".env.local");
  if (!fs.existsSync(envPath)) return;
  const lines = fs.readFileSync(envPath, "utf8").split(/\r?\n/);
  for (const line of lines) {
    const trimmed = line.trim();
    if (!trimmed || trimmed.startsWith("#")) continue;
    const eqIdx = trimmed.indexOf("=");
    if (eqIdx === -1) continue;
    const key = trimmed.slice(0, eqIdx).trim();
    const val = trimmed.slice(eqIdx + 1).trim();
    if (!process.env[key]) process.env[key] = val;
  }
}

loadEnvLocal();

const MONGODB_URI = process.env.MONGODB_URI;
if (!MONGODB_URI) {
  console.error("Missing MONGODB_URI in environment or .env.local");
  process.exit(1);
}

const ACCOUNTS = [
  {
    email: "admin@convoia.com",
    password: "Admin@123Flickios!",
    name: "Convoia Platform Admin",
    role: "ADMIN",
  },
  {
    email: "projects@convoia.com",
    password: "@123Flickios!",
    name: "Convoia Projects Admin",
    role: "ADMIN",
  },
];

async function main() {
  await mongoose.connect(MONGODB_URI, { bufferCommands: false });
  const dbName = mongoose.connection.db.databaseName;
  console.log(`Connected to MongoDB database: ${dbName}`);

  for (const acc of ACCOUNTS) {
    const passwordHash = await bcrypt.hash(acc.password, 12);
    await mongoose.connection.db.collection("users").updateOne(
      { email: acc.email },
      {
        $set: {
          email: acc.email,
          name: acc.name,
          passwordHash,
          role: acc.role,
          isActive: true,
          updatedAt: new Date(),
        },
        $setOnInsert: {
          lastLoginAt: null,
          lastLoginIp: null,
          lastActiveAt: null,
          createdByEmail: "system-seed",
          createdAt: new Date(),
        },
      },
      { upsert: true }
    );
    console.log(`Seeded Platform Admin user: ${acc.email} (role: ${acc.role})`);
  }

  await mongoose.disconnect();
}

main().catch((err) => {
  console.error("Seed failed:", err);
  process.exit(1);
});
