/**
 * Test-only fixtures for the client cabinet and serviced buildings.
 * Refuses to run unless the database is local and marked disposable.
 */
import { PrismaClient } from "@prisma/client";

const url = process.env.DATABASE_URL || "";
if (!/127\.0\.0\.1|localhost/.test(url)) {
  console.error("seed-cabinet-demo refused: DATABASE_URL is not local.");
  process.exit(1);
}

const prisma = new PrismaClient();
const marker = await prisma.$queryRaw`SELECT 1 FROM e2e_disposable_marker LIMIT 1`.catch(() => []);
if (!Array.isArray(marker) || !marker.length) {
  console.error("seed-cabinet-demo refused: database is not marked disposable.");
  process.exit(1);
}

const row = await prisma.legacyWorkspace.findUnique({ where: { workspace_id: "primary" } });
if (!row) {
  console.error("workspace missing");
  process.exit(1);
}
const payload = row.payload;
const now = new Date().toISOString();
const token = "cafebabecafebabecafebabecafebabecafebabecafebabe";
const client = {
  id: "cab-demo-b2b",
  name: "Harbor Management",
  companyName: "Harbor Management",
  accountType: "b2b",
  relationshipType: "regular",
  companyType: "property_management",
  phone: "+13105550100",
  email: "office@example.test",
  address: "100 Test Plaza, Los Angeles, CA 90017",
  legalAddress: "100 Test Plaza, Los Angeles, CA 90017",
  referralCode: "HAR-1001",
  createdAt: now,
  contacts: [
    { name: "Alex Rivera", role: "Property manager", phone: "+13105550101", email: "alex@example.test" },
    { name: "Sam Chen", role: "Building engineer", phone: "+13105550102", email: "sam@example.test" },
  ],
  addresses: [
    { id: "cab-a1", label: "Test Plaza", address: "100 Test Plaza, Los Angeles, CA 90017", isPrimary: true },
    { id: "cab-a2", label: "Sample Residences", address: "200 Demo Court, Pasadena, CA 91101" },
  ],
  portalAccess: { enabled: true, token, grantedAt: now, grantedBy: "seed", revokedAt: null },
  bonusLedger: [
    { id: "bon1", at: "2026-12-01T18:00:00Z", kind: "accrued", amount: 150, note: "Referral credit", by: "owner" },
    { id: "bon2", at: "2026-12-12T18:00:00Z", kind: "paid", amount: 50, note: "Owner recorded payout", by: "owner" },
  ],
};
const building = {
  id: "bld-demo-plaza",
  name: "Test Plaza",
  type: "business_center",
  address: "100 Test Plaza, Los Angeles, CA 90017",
  managerClientId: client.id,
  exclusive: true,
  contractFrom: "2026-01-01",
  contractTo: "2027-01-01",
  units: ["Suite 400", "Suite 410"],
  notes: "Test building only.",
  createdAt: now,
  updatedAt: now,
};
const hoa = {
  id: "bld-demo-hoa",
  name: "Sample Residences HOA",
  type: "residential",
  address: "200 Demo Court, Pasadena, CA 91101",
  managerClientId: client.id,
  exclusive: true,
  contractFrom: "2026-03-01",
  contractTo: "2027-03-01",
  units: ["Unit 12", "Unit 18"],
  notes: "Test HOA only.",
  createdAt: now,
  updatedAt: now,
};
const orders = [
  {
    id: "cab-demo-o1",
    number: "R-TEST-801",
    clientId: client.id,
    status: "completed",
    createdAt: "2026-11-02T18:00:00Z",
    installationDoneAt: "2026-11-20T20:00:00Z",
    actSignedAt: "2026-11-21T18:00:00Z",
    address: building.address,
    addressUnit: "Suite 400",
    unit: "Suite 400",
    buildingId: building.id,
    serviceTypes: ["solar_film"],
    extraServices: [{ label: "Solar film", qty: 240, unit: "sqft", unitPrice: 12, price: 2880 }],
    paid: 2880,
    payments: [
      { amount: 1440, date: "2026-11-10", method: "Zelle" },
      { amount: 1440, date: "2026-11-22", method: "Check" },
    ],
    photos: [],
    measurements: { rooms: [{ name: "Suite 400", windows: [{ width: 48, height: 60, qty: 12, pricePerSqft: 12 }] }] },
    timeline: [{ at: "2026-11-21T18:00:00Z", key: "act_signed" }],
  },
  {
    id: "cab-demo-o2",
    number: "R-TEST-802",
    clientId: client.id,
    status: "proposal_sent",
    createdAt: "2026-12-10T18:00:00Z",
    address: hoa.address,
    addressUnit: "Unit 12",
    unit: "Unit 12",
    buildingId: hoa.id,
    serviceTypes: ["privacy_film"],
    extraServices: [{ label: "Privacy film", qty: 80, unit: "sqft", unitPrice: 14, price: 1120 }],
    paid: 0,
    payments: [],
    measurements: { rooms: [{ name: "Unit 12", windows: [{ width: 36, height: 48, qty: 6, pricePerSqft: 14 }] }] },
  },
];

const clients = [...(payload.clients || []).filter((item) => item.id !== client.id), client];
const nextOrders = [...(payload.orders || []).filter((item) => !String(item.id).startsWith("cab-demo-")), ...orders];
const buildings = [...(payload.servicedBuildings || []).filter((item) => !String(item.id).startsWith("bld-demo-")), building, hoa];
const settings = { ...(payload.settings || {}), clientCabinet: { enabled: true, linkHours: 168, codeMinutes: 60, codeLength: 6, eligible: "regular_or_b2b" } };

await prisma.legacyWorkspace.update({
  where: { workspace_id: "primary" },
  data: { payload: { ...payload, clients, orders: nextOrders, servicedBuildings: buildings, settings }, revision: { increment: 1 } },
});
console.log("seeded cabinet demo", { token, client: client.id, buildings: buildings.length });
await prisma.$disconnect();
