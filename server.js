const express = require("express");
const cors = require("cors");
const morgan = require("morgan");
const cookieParser = require("cookie-parser");
const multer = require("multer");
const fs = require("fs");
const path = require("path");

const app = express();

// ---- config ----
const PORT = process.env.PORT || 8080;
const VALID_BEARER = process.env.VALID_BEARER || "testtoken123";
const VALID_API_KEY = process.env.VALID_API_KEY || "apikey123";

// Ensure uploads folder exists
const UPLOAD_DIR = path.join(__dirname, "uploads");
if (!fs.existsSync(UPLOAD_DIR)) fs.mkdirSync(UPLOAD_DIR);

const upload = multer({ dest: UPLOAD_DIR });

// ---- middleware ----
app.use(cors({ origin: true, credentials: true }));
app.use(morgan("dev"));
app.use(cookieParser());

app.use(express.json({ limit: "5mb" }));
app.use(express.urlencoded({ extended: true, limit: "5mb" }));
app.use(express.text({ type: ["text/*", "application/xml", "application/*+xml"], limit: "5mb" }));
app.use(express.raw({ type: ["application/octet-stream"], limit: "20mb" }));

// ---------------------------
// Dummy in-memory data store
// ---------------------------
const countries = ["India", "USA", "UK", "Canada", "Germany", "Japan", "Australia", "Singapore"];
const firstNames = ["Amit", "Riya", "John", "Sara", "Mohit", "Ananya", "David", "Emma", "Kunal", "Sophia"];
const lastNames = ["Sharma", "Das", "Smith", "Brown", "Khan", "Roy", "Wilson", "Taylor", "Gupta", "Miller"];

function randInt(min, max) {
  return Math.floor(Math.random() * (max - min + 1)) + min;
}
function pick(arr) {
  return arr[randInt(0, arr.length - 1)];
}
function makeId(prefix = "id") {
  return `${prefix}_${Math.random().toString(16).slice(2)}${Date.now().toString(16)}`;
}
function makePerson(i) {
  const first = pick(firstNames);
  const last = pick(lastNames);
  return {
    id: `p_${i}`,
    name: `${first} ${last}`,
    age: randInt(18, 60),
    country: pick(countries),
    email: `${first.toLowerCase()}.${last.toLowerCase()}${i}@example.com`,
    phone: `+91-${randInt(7000000000, 9999999999)}`,
    status: pick(["active", "inactive"]),
    createdAt: new Date(Date.now() - randInt(1, 120) * 86400000).toISOString()
  };
}
function makeProduct(i) {
  const names = ["CRM Suite", "Helpdesk Pro", "Sales Pipeline", "Email Automation", "Analytics Pack", "Chat Widget"];
  return {
    id: `prd_${i}`,
    name: `${pick(names)} ${randInt(1, 5)}`,
    price: randInt(19, 499),
    currency: "USD",
    inStock: Math.random() > 0.2,
    tags: [pick(["sales", "support", "marketing", "ops"]), pick(["startup", "smb", "enterprise"])],
    createdAt: new Date(Date.now() - randInt(1, 200) * 86400000).toISOString()
  };
}
function makeOrder(i) {
  return {
    id: `ord_${i}`,
    customerId: `p_${randInt(1, 50)}`,
    amount: randInt(50, 2000),
    currency: "USD",
    status: pick(["pending", "paid", "failed", "refunded"]),
    items: [
      { productId: `prd_${randInt(1, 30)}`, qty: randInt(1, 3) },
      { productId: `prd_${randInt(1, 30)}`, qty: randInt(1, 2) }
    ],
    createdAt: new Date(Date.now() - randInt(1, 90) * 86400000).toISOString()
  };
}

let people = Array.from({ length: 50 }, (_, i) => makePerson(i + 1));
let products = Array.from({ length: 30 }, (_, i) => makeProduct(i + 1));
let orders = Array.from({ length: 60 }, (_, i) => makeOrder(i + 1));

// Generic helper: filter/search/sort/paginate
function listResponse(req, data, searchableFields = []) {
  let out = [...data];

  // search: ?q=john
  const q = (req.query.q || "").toString().trim().toLowerCase();
  if (q && searchableFields.length) {
    out = out.filter((item) =>
      searchableFields.some((f) => String(item[f] ?? "").toLowerCase().includes(q))
    );
  }

  // filter by country/status if present
  if (req.query.country) out = out.filter((x) => x.country === req.query.country);
  if (req.query.status) out = out.filter((x) => x.status === req.query.status);

  // sort: ?sort=age or ?sort=-createdAt
  const sort = (req.query.sort || "").toString();
  if (sort) {
    const desc = sort.startsWith("-");
    const key = desc ? sort.slice(1) : sort;
    out.sort((a, b) => {
      const av = a[key];
      const bv = b[key];
      if (av === bv) return 0;
      return (av > bv ? 1 : -1) * (desc ? -1 : 1);
    });
  }

  // paginate: ?page=1&limit=10
  const page = Math.max(1, Number(req.query.page || 1));
  const limit = Math.max(1, Math.min(100, Number(req.query.limit || 10)));
  const total = out.length;
  const start = (page - 1) * limit;
  const items = out.slice(start, start + limit);

  return {
    ok: true,
    page,
    limit,
    total,
    totalPages: Math.ceil(total / limit),
    items
  };
}

// ---- auth middleware ----
function requireBearer(req, res, next) {
  const auth = req.get("authorization") || "";
  const token = auth.startsWith("Bearer ") ? auth.slice(7) : "";
  if (token !== VALID_BEARER) {
    return res.status(401).json({
      ok: false,
      error: "Unauthorized",
      expected: "Authorization: Bearer <token>",
      hint: `Use token '${VALID_BEARER}' for testing`
    });
  }
  next();
}

// ---- routes ----
app.get("/health", (req, res) => {
  res.json({ ok: true, status: "up", time: new Date().toISOString() });
});

// ----------------------
// DUMMY DATA ENDPOINTS
// ----------------------

// People list (supports q, country, status, sort, page, limit)
// Example: /api/people?q=riya&country=India&sort=-age&page=1&limit=5
app.get("/api/people", (req, res) => {
  res.json(listResponse(req, people, ["name", "email", "country"]));
});

// Get single person
app.get("/api/people/:id", (req, res) => {
  const item = people.find((p) => p.id === req.params.id);
  if (!item) return res.status(404).json({ ok: false, message: "Person not found" });
  res.json({ ok: true, item });
});

// Create person (JSON body)
app.post("/api/people", (req, res) => {
  const body = req.body || {};
  const item = {
    id: makeId("p"),
    name: body.name || "New User",
    age: Number(body.age || 25),
    country: body.country || "India",
    email: body.email || `user.${Date.now()}@example.com`,
    phone: body.phone || `+91-${randInt(7000000000, 9999999999)}`,
    status: body.status || "active",
    createdAt: new Date().toISOString()
  };
  people.unshift(item);
  res.status(201).json({ ok: true, message: "Person created", item });
});

// Update person (PUT = replace-ish)
app.put("/api/people/:id", (req, res) => {
  const idx = people.findIndex((p) => p.id === req.params.id);
  if (idx === -1) return res.status(404).json({ ok: false, message: "Person not found" });

  const body = req.body || {};
  const updated = {
    ...people[idx],
    name: body.name ?? people[idx].name,
    age: body.age ?? people[idx].age,
    country: body.country ?? people[idx].country,
    email: body.email ?? people[idx].email,
    phone: body.phone ?? people[idx].phone,
    status: body.status ?? people[idx].status
  };
  people[idx] = updated;
  res.json({ ok: true, message: "Person updated", item: updated });
});

// Patch person (PATCH = partial)
app.patch("/api/people/:id", (req, res) => {
  const idx = people.findIndex((p) => p.id === req.params.id);
  if (idx === -1) return res.status(404).json({ ok: false, message: "Person not found" });

  people[idx] = { ...people[idx], ...(req.body || {}) };
  res.json({ ok: true, message: "Person patched", item: people[idx] });
});

// Delete person
app.delete("/api/people/:id", (req, res) => {
  const idx = people.findIndex((p) => p.id === req.params.id);
  if (idx === -1) return res.status(404).json({ ok: false, message: "Person not found" });

  const removed = people.splice(idx, 1)[0];
  res.json({ ok: true, message: "Person deleted", item: removed });
});

// Products list
app.get("/api/products", (req, res) => {
  res.json(listResponse(req, products, ["name"]));
});

// Orders list
app.get("/api/orders", (req, res) => {
  // add filter by status: /api/orders?status=paid
  let out = [...orders];
  if (req.query.status) out = out.filter((o) => o.status === req.query.status);

  // basic pagination
  const page = Math.max(1, Number(req.query.page || 1));
  const limit = Math.max(1, Math.min(100, Number(req.query.limit || 10)));
  const total = out.length;
  const start = (page - 1) * limit;

  res.json({
    ok: true,
    page,
    limit,
    total,
    totalPages: Math.ceil(total / limit),
    items: out.slice(start, start + limit)
  });
});

// Auth-protected dummy endpoint (returns user profile)
app.get("/api/me", requireBearer, (req, res) => {
  res.json({
    ok: true,
    user: {
      id: "u_1",
      name: "Demo Admin",
      role: "admin",
      country: "India",
      permissions: ["read", "write", "delete"],
      tokenHint: VALID_BEARER
    }
  });
});

// ----------------------
// Existing testing endpoints (optional)
// ----------------------
app.get("/api/slow", async (req, res) => {
  const ms = Number(req.query.ms || 2000);
  await new Promise((r) => setTimeout(r, ms));
  res.json({ ok: true, message: `Responded after ${ms}ms delay` });
});

app.get("/api/status/:code", (req, res) => {
  const code = Number(req.params.code || 200);
  res.status(code).json({ ok: code < 400, code, message: `Returned status ${code}` });
});

app.post("/api/form-data", upload.single("file"), (req, res) => {
  res.json({
    ok: true,
    message: "multipart/form-data received",
    fields: req.body,
    file: req.file
      ? {
          fieldname: req.file.fieldname,
          originalname: req.file.originalname,
          mimetype: req.file.mimetype,
          size: req.file.size,
          savedAs: req.file.filename
        }
      : null
  });
});

// ---- error handler ----
app.use((err, req, res, next) => {
  console.error(err);
  res.status(500).json({ ok: false, error: "Internal Server Error", message: err.message });
});

// ---- start ----
app.listen(PORT, () => {
  console.log(`Mock API running on http://localhost:${PORT}`);
  console.log(`Bearer token for /api/me = ${VALID_BEARER}`);
});
