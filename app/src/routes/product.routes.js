
const express = require("express");
const fs = require("fs/promises");
const path = require("path");
const crypto = require("crypto");

const pool = require("../config/database");

const {
  requireAuth,
  requireRole
} = require("../middleware/auth.middleware");

const uploadProductImage = require("../middleware/upload.middleware");

const router = express.Router();

// Validate an HTTPS image URL
function isValidImageUrl(value) {
  if (value === null || value === undefined || value === "") {
    return true;
  }

  if (typeof value !== "string" || value.length > 2048) {
    return false;
  }

  try {
    const parsedUrl = new URL(value);

    return (
      parsedUrl.protocol === "https:" &&
      parsedUrl.hostname.length > 0 &&
      !parsedUrl.username &&
      !parsedUrl.password
    );
  } catch {
    return false;
  }
}

// Get published products (public)
router.get("/", async (req, res) => {
  try {
    const [products] = await pool.execute(
      `SELECT
        p.product_id,
        p.product_name,
        p.description,
        p.price,
        p.stock_quantity,
        p.category_id,
        c.category_name,
        p.image_url,
        p.created_at
      FROM PRODUCTS p
      INNER JOIN CATEGORIES c
        ON p.category_id = c.category_id
      WHERE p.product_status = 'PUBLISHED'
        AND c.is_active = 1
      ORDER BY p.created_at DESC`
    );

    return res.status(200).json({
      success: true,
      count: products.length,
      products
    });
  } catch (error) {
    console.error("Products retrieval error:", error.code || "UNKNOWN_ERROR");

    return res.status(500).json({
      success: false,
      message: "Unable to retrieve products"
    });
  }
});

// Get products owned by the authenticated vendor
router.get(
  "/mine",
  requireAuth,
  requireRole("VENDOR"),
  async (req, res) => {
    try {
      const [vendors] = await pool.execute(
        `SELECT vendor_id
         FROM VENDORS
         WHERE user_id = ?
           AND approval_status = 'APPROVED'
         LIMIT 1`,
        [req.session.user.user_id]
      );

      if (vendors.length === 0) {
        return res.status(403).json({
          success: false,
          message: "Approved vendor account required"
        });
      }

      const [products] = await pool.execute(
        `SELECT
          product_id,
          product_name,
          description,
          price,
          stock_quantity,
          category_id,
          image_url,
          product_status,
          created_at,
          updated_at
        FROM PRODUCTS
        WHERE vendor_id = ?
        ORDER BY created_at DESC`,
        [vendors[0].vendor_id]
      );

      return res.status(200).json({
        success: true,
        count: products.length,
        products
      });
    } catch (error) {
      console.error("Vendor products error:", error.code || "UNKNOWN_ERROR");

      return res.status(500).json({
        success: false,
        message: "Unable to retrieve vendor products"
      });
    }
  }
);

// Create a product (approved VENDOR only)
router.post(
  "/",
  requireAuth,
  requireRole("VENDOR"),
  uploadProductImage,
  async (req, res) => {
    let savedImagePath = null;

    try {
      const productName =
        typeof req.body.product_name === "string"
          ? req.body.product_name.trim()
          : "";

      const description =
        typeof req.body.description === "string"
          ? req.body.description.trim()
          : null;

      const price = Number(req.body.price);
      const stockQuantity = Number(req.body.stock_quantity);
      const categoryId = Number(req.body.category_id);

      const imageUrl = req.file
        ? null
        : (
            req.body.image_url === undefined ||
            req.body.image_url === null ||
            req.body.image_url === ""
              ? null
              : req.body.image_url
          );

      if (productName.length < 2 || productName.length > 200) {
        return res.status(400).json({
          success: false,
          message: "Product name must be between 2 and 200 characters"
        });
      }

      if (description && description.length > 10000) {
        return res.status(400).json({
          success: false,
          message: "Description must not exceed 10000 characters"
        });
      }

      if (
        !Number.isFinite(price) ||
        price <= 0 ||
        price > 99999999.99
      ) {
        return res.status(400).json({
          success: false,
          message: "Price must be a valid positive amount"
        });
      }

      if (
        !Number.isSafeInteger(stockQuantity) ||
        stockQuantity < 0
      ) {
        return res.status(400).json({
          success: false,
          message: "Stock quantity must be a non-negative integer"
        });
      }

      if (
        !Number.isSafeInteger(categoryId) ||
        categoryId <= 0
      ) {
        return res.status(400).json({
          success: false,
          message: "A valid category ID is required"
        });
      }

      if (!isValidImageUrl(imageUrl)) {
        return res.status(400).json({
          success: false,
          message: "Image URL must be a valid HTTPS URL"
        });
      }

      const [vendors] = await pool.execute(
        `SELECT v.vendor_id
         FROM VENDORS v
         INNER JOIN USERS u
           ON v.user_id = u.user_id
         WHERE v.user_id = ?
           AND v.approval_status = 'APPROVED'
           AND u.role = 'VENDOR'
           AND u.is_active = 1
         LIMIT 1`,
        [req.session.user.user_id]
      );

      if (vendors.length === 0) {
        return res.status(403).json({
          success: false,
          message: "Active approved vendor account required"
        });
      }

      const [categories] = await pool.execute(
        `SELECT category_id
         FROM CATEGORIES
         WHERE category_id = ?
           AND is_active = 1
         LIMIT 1`,
        [categoryId]
      );

      if (categories.length === 0) {
        return res.status(400).json({
          success: false,
          message: "Selected category does not exist or is inactive"
        });
      }

      let finalImageUrl = imageUrl;

      if (req.file) {
        const extension = req.file.detectedExtension;

        if (!["jpg", "png", "webp"].includes(extension)) {
          return res.status(400).json({
            success: false,
            message: "Unsupported image format"
          });
        }

        const fileName = `${crypto.randomUUID()}.${extension}`;
        const uploadDirectory = path.resolve(
          __dirname,
          "../../uploads/products"
        );

        await fs.mkdir(uploadDirectory, { recursive: true });

        savedImagePath = path.join(uploadDirectory, fileName);

        await fs.writeFile(savedImagePath, req.file.buffer, {
          flag: "wx"
        });

        finalImageUrl = `/uploads/products/${fileName}`;
      }

      const [result] = await pool.execute(
        `INSERT INTO PRODUCTS
          (
            vendor_id,
            product_name,
            description,
            price,
            stock_quantity,
            category_id,
            image_url
          )
         VALUES (?, ?, ?, ?, ?, ?, ?)`,
        [
          vendors[0].vendor_id,
          productName,
          description,
          price,
          stockQuantity,
          categoryId,
          finalImageUrl
        ]
      );

      return res.status(201).json({
        success: true,
        message: "Product created successfully",
        product: {
          product_id: result.insertId,
          vendor_id: vendors[0].vendor_id,
          product_name: productName,
          description,
          price,
          stock_quantity: stockQuantity,
          category_id: categoryId,
          image_url: finalImageUrl,
          product_status: "DRAFT"
        }
      });
    } catch (error) {
      if (savedImagePath) {
        try {
          await fs.unlink(savedImagePath);
        } catch (cleanupError) {
          console.error("Image cleanup error:", cleanupError.code || "UNKNOWN_ERROR");
        }
      }

      console.error("Product creation error:", error);

      return res.status(500).json({
        success: false,
        message: "Unable to create product"
      });
    }
  }
);

module.exports = router;
