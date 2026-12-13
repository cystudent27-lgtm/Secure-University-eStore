const path = require("path");
const fs = require("fs");
const appRoot = fs.existsSync(path.join(__dirname, "..", "node_modules")) ? path.join(__dirname, "..") : path.join(__dirname, "..", "app");
const appNodeModules = path.join(appRoot, "node_modules");
require(path.join(appNodeModules, "dotenv")).config({ path: path.join(appRoot, ".env") });
const mysql = require(path.join(appNodeModules, "mysql2/promise"));
const bcrypt = require(path.join(appNodeModules, "bcrypt"));
const TARGETS = {
  CUSTOMER: 100,
  VENDOR: 10,
  PRODUCTS: 200,
  ORDERS: 300,
  REVIEWS: 400,
  COUPONS: 10
};

async function count(conn, table, where = "") {
  const [rows] = await conn.query(
    `SELECT COUNT(*) AS total FROM ${table} ${where}`
  );
  return Number(rows[0].total);
}

async function main() {
  const conn = await mysql.createConnection({
    host: process.env.DB_HOST || "127.0.0.1",
    port: Number(process.env.DB_PORT || 3306),
    database: process.env.DB_NAME || "estore_db",
    user: process.env.DB_USER || "root",
    password: process.env.DB_PASSWORD,
    charset: "utf8mb4"
  });

  try {
    await conn.beginTransaction();

    const passwordHash = await bcrypt.hash("DemoPass!2026", 10);

    const [admins] = await conn.query(
      "SELECT user_id FROM USERS WHERE role='STORE_ADMIN' ORDER BY user_id LIMIT 1"
    );

    if (!admins.length) {
      throw new Error("A STORE_ADMIN account is required.");
    }

    const adminId = admins[0].user_id;

    let [categories] = await conn.query(
      "SELECT category_id FROM CATEGORIES ORDER BY category_id LIMIT 1"
    );

    if (!categories.length) {
      const [result] = await conn.execute(
        "INSERT INTO CATEGORIES (category_name, description) VALUES (?, ?)",
        ["Electronics", "Demo category for M2 seed data"]
      );
      categories = [{ category_id: result.insertId }];
    }

    const categoryId = categories[0].category_id;

    // Customers
    const customerCount = await count(
      conn, "USERS", "WHERE role='CUSTOMER'"
    );

    for (let i = customerCount + 1; i <= TARGETS.CUSTOMER; i++) {
      const n = String(i).padStart(3, "0");

      await conn.execute(
        "INSERT IGNORE INTO USERS (full_name,email,password_hash,role,is_active) VALUES (?,?,?,?,1)",
        [
          `Demo Customer ${n}`,
          `seed.customer${n}@demo.estore.local`,
          passwordHash,
          "CUSTOMER"
        ]
      );
    }

    // Vendors
    const vendorCount = await count(conn, "VENDORS");

    for (let i = vendorCount + 1; i <= TARGETS.VENDOR; i++) {
      const n = String(i).padStart(3, "0");
      const email = `seed.vendor${n}@demo.estore.local`;

      await conn.execute(
        "INSERT IGNORE INTO USERS (full_name,email,password_hash,role,is_active) VALUES (?,?,?,?,1)",
        [
          `Demo Vendor ${n}`,
          email,
          passwordHash,
          "VENDOR"
        ]
      );

      const [users] = await conn.execute(
        "SELECT user_id FROM USERS WHERE email=?",
        [email]
      );

      const [existing] = await conn.execute(
        "SELECT vendor_id FROM VENDORS WHERE user_id=?",
        [users[0].user_id]
      );

      if (!existing.length) {
        await conn.execute(
          "INSERT INTO VENDORS (user_id,store_name,store_description,approval_status,approved_by,approved_at) VALUES (?,?,?,?,?,NOW())",
          [
            users[0].user_id,
            `Demo Store ${n}`,
            "Fictional store generated for M2 testing",
            "APPROVED",
            adminId
          ]
        );
      }
    }

    // Security auditor
    const [auditors] = await conn.query(
      "SELECT user_id FROM USERS WHERE role='SECURITY_AUDITOR' LIMIT 1"
    );

    if (!auditors.length) {
      await conn.execute(
        "INSERT INTO USERS (full_name,email,password_hash,role,is_active) VALUES (?,?,?,?,1)",
        [
          "Demo Security Auditor",
          "seed.auditor@demo.estore.local",
          passwordHash,
          "SECURITY_AUDITOR"
        ]
      );
    }

    // Products
    const [vendors] = await conn.query(
      "SELECT vendor_id FROM VENDORS ORDER BY vendor_id"
    );

    let productCount = await count(conn, "PRODUCTS");

    for (let i = productCount + 1; i <= TARGETS.PRODUCTS; i++) {
      const n = String(i).padStart(3, "0");

      await conn.execute(
        "INSERT INTO PRODUCTS (vendor_id,product_name,description,price,stock_quantity,category_id,image_url,product_status) VALUES (?,?,?,?,?,?,NULL,'PUBLISHED')",
        [
          vendors[(i - 1) % vendors.length].vendor_id,
          `Demo Product ${n}`,
          "Fictional product generated for M2 functional testing",
          (5 + (i % 95) + 0.99).toFixed(2),
          25 + (i % 75),
          categoryId
        ]
      );
    }

    const [customers] = await conn.query(
      "SELECT user_id FROM USERS WHERE role='CUSTOMER' ORDER BY user_id"
    );

    const [products] = await conn.query(
      "SELECT product_id,product_name,price FROM PRODUCTS ORDER BY product_id"
    );

    // Orders, order items and payment records
    let orderCount = await count(conn, "ORDERS");

    while (orderCount < TARGETS.ORDERS) {
      const orderNumber = orderCount + 1;
      const customerId =
        customers[(orderNumber - 1) % customers.length].user_id;

      const p1 = products[(orderNumber - 1) % products.length];
      const p2 = products[orderNumber % products.length];

      const items = orderNumber <= 103 ? [p1, p2] : [p1];

      const subtotal = items.reduce(
        (sum, product) => sum + Number(product.price),
        0
      );

      const [orderResult] = await conn.execute(
        "INSERT INTO ORDERS (customer_id,coupon_id,order_status,subtotal,discount_amount,total_amount,shipping_address_snapshot) VALUES (?,NULL,'PAID',0,0,0,?)",
        [
          customerId,
          JSON.stringify({
            name: "Demo Customer",
            street: "University Street",
            city: "Amman",
            country: "Jordan"
          })
        ]
      );

      await conn.execute(
        "UPDATE ORDERS SET subtotal=?,total_amount=? WHERE order_id=?",
        [
          subtotal.toFixed(2),
          subtotal.toFixed(2),
          orderResult.insertId
        ]
      );

      for (const product of items) {
        const price = Number(product.price);

        await conn.execute(
          "INSERT INTO ORDER_ITEMS (order_id,product_id,product_name_snapshot,quantity,unit_price,line_total) VALUES (?,?,?,?,?,?)",
          [
            orderResult.insertId,
            product.product_id,
            product.product_name,
            1,
            price.toFixed(2),
            price.toFixed(2)
          ]
        );
      }

      await conn.execute(
        "INSERT INTO PAYMENTS (order_id,payment_reference,webhook_event_id,payment_status,amount,currency,provider,paid_at) VALUES (?,?,NULL,'VERIFIED',?,'JOD','SEED',NOW())",
        [
          orderResult.insertId,
          `SEED-PAY-${orderResult.insertId}`,
          subtotal.toFixed(2)
        ]
      );

      orderCount++;
    }

    // Reviews
    const existingReviews = await count(conn, "REVIEWS");
    const reviewsNeeded = Math.max(
      0,
      TARGETS.REVIEWS - existingReviews
    );

    if (reviewsNeeded > 0) {
      const [reviewable] = await conn.query(
        "SELECT oi.order_item_id,oi.product_id,o.customer_id FROM ORDER_ITEMS oi JOIN ORDERS o ON o.order_id=oi.order_id LEFT JOIN REVIEWS r ON r.order_item_id=oi.order_item_id WHERE r.review_id IS NULL ORDER BY oi.order_item_id LIMIT ?",
        [reviewsNeeded]
      );

      for (let i = 0; i < reviewable.length; i++) {
        const item = reviewable[i];

        await conn.execute(
          "INSERT INTO REVIEWS (customer_id,product_id,order_item_id,rating,review_text) VALUES (?,?,?,?,?)",
          [
            item.customer_id,
            item.product_id,
            item.order_item_id,
            i % 5 === 0 ? 4 : 5,
            "Fictional review generated for M2 testing."
          ]
        );
      }
    }

    // Coupons
    const couponCount = await count(conn, "COUPONS");

    for (let i = couponCount + 1; i <= TARGETS.COUPONS; i++) {
      const n = String(i).padStart(2, "0");

      await conn.execute(
        "INSERT IGNORE INTO COUPONS (coupon_code,discount_type,discount_value,max_uses,used_count,start_at,expires_at,is_active) VALUES (?,'PERCENTAGE',10,100,0,DATE_SUB(NOW(),INTERVAL 1 DAY),DATE_ADD(NOW(),INTERVAL 1 YEAR),1)",
        [`SEED${n}OFF`]
      );
    }

    await conn.commit();

    const summary = {
      customers: await count(conn, "USERS", "WHERE role='CUSTOMER'"),
      vendors: await count(conn, "VENDORS"),
      securityAuditors: await count(conn, "USERS", "WHERE role='SECURITY_AUDITOR'"),
      products: await count(conn, "PRODUCTS"),
      orders: await count(conn, "ORDERS"),
      orderItems: await count(conn, "ORDER_ITEMS"),
      reviews: await count(conn, "REVIEWS"),
      coupons: await count(conn, "COUPONS")
    };

    console.log(
      "M2 seed completed:",
      JSON.stringify(summary, null, 2)
    );

    console.log(
      "Generated demo-account password: DemoPass!2026"
    );

  } catch (error) {
    await conn.rollback();
    console.error(
      "M2 seed failed; transaction rolled back:",
      error.message
    );
    process.exitCode = 1;

  } finally {
    await conn.end();
  }
}

main().catch(error => {
  console.error(error);
  process.exitCode = 1;
});
