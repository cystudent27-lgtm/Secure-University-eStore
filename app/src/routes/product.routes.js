

const express = require("express");
const fs = require("fs/promises");
const path = require("path");
const crypto = require("crypto");
const { XMLParser, XMLValidator } = require("fast-xml-parser");

const pool = require("../config/database");

const {
    requireAuth,
    requireRole
} = require("../middleware/auth.middleware");

const uploadProductImage = require("../middleware/upload.middleware");

const router = express.Router();
async function logIdorAttempt(req, id) {
    try {
        await pool.execute("INSERT INTO SECURITY_EVENTS (user_id,event_type,severity,source_ip,description,endpoint) VALUES (?,?,?,?,?,?)", [req.session?.user?.user_id || null,"IDOR_ATTEMPT","HIGH",req.ip,"Unauthorized product access attempt: "+id,req.originalUrl]);
    } catch (e) { console.error("IDOR log failed:",e.message); }
}

const xmlParser = new XMLParser({
    ignoreAttributes: false,
    attributeNamePrefix: "@_",
    processEntities: false,
    parseTagValue: false,
    trimValues: true
});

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
        console.error(
            "Products retrieval error:",
            error.code || "UNKNOWN_ERROR"
        );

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
            console.error(
                "Vendor products error:",
                error.code || "UNKNOWN_ERROR"
            );

            return res.status(500).json({
                success: false,
                message: "Unable to retrieve vendor products"
            });
        }
    }
);

// Secure XML catalogue import
router.post(
    "/import",
    requireAuth,
    requireRole("VENDOR"),
    (req, res, next) => {
        if (!req.is(["application/xml", "text/xml"])) {
            return res.status(415).json({
                success: false,
                message: "Content-Type must be application/xml or text/xml"
            });
        }

        next();
    },
    express.text({
        type: ["application/xml", "text/xml"],
        limit: "64kb",
        defaultCharset: "utf-8"
    }),
    async (req, res) => {
        let connection;
        let transactionStarted = false;

        try {
            const xml = req.body;

            if (typeof xml !== "string" || xml.trim().length === 0) {
                return res.status(400).json({
                    success: false,
                    message: "XML catalogue body is required"
                });
            }

            if (Buffer.byteLength(xml, "utf8") > 64 * 1024) {
                return res.status(413).json({
                    success: false,
                    message: "XML catalogue exceeds the 64 KB limit"
                });
            }

            // Reject DTD and entity declarations before parsing.
            if (/<!\s*(DOCTYPE|ENTITY)\b/i.test(xml)) {
                return res.status(400).json({
                    success: false,
                    message: "DOCTYPE and entity declarations are not allowed"
                });
            }

            const validation = XMLValidator.validate(xml);

            if (validation !== true) {
                return res.status(400).json({
                    success: false,
                    message: "Invalid XML document"
                });
            }

            let parsed;

            try {
                parsed = xmlParser.parse(xml);
            } catch {
                return res.status(400).json({
                    success: false,
                    message: "XML parsing failed"
                });
            }

            if (
                !parsed ||
                typeof parsed !== "object" ||
                Array.isArray(parsed) ||
                Object.keys(parsed).length !== 1 ||
                !parsed.catalogue ||
                typeof parsed.catalogue !== "object" ||
                Array.isArray(parsed.catalogue) ||
                Object.keys(parsed.catalogue).length !== 1 ||
                !Object.prototype.hasOwnProperty.call(
                    parsed.catalogue,
                    "product"
                )
            ) {
                return res.status(400).json({
                    success: false,
                    message: "XML must contain a catalogue with product elements"
                });
            }

            const rawProducts = parsed.catalogue.product;
            const products = Array.isArray(rawProducts)
                ? rawProducts
                : [rawProducts];

            if (products.length < 1 || products.length > 50) {
                return res.status(400).json({
                    success: false,
                    message: "Catalogue must contain between 1 and 50 products"
                });
            }

            const allowedFields = new Set([
                "name",
                "description",
                "price",
                "stock_quantity",
                "category_id",
                "image_url"
            ]);

            const validatedProducts = [];

            for (const product of products) {
                if (
                    !product ||
                    typeof product !== "object" ||
                    Array.isArray(product)
                ) {
                    return res.status(400).json({
                        success: false,
                        message: "Invalid product element"
                    });
                }

                const keys = Object.keys(product);

                if (
                    keys.some(key => !allowedFields.has(key)) ||
                    !["name", "price", "stock_quantity", "category_id"]
                        .every(key =>
                            Object.prototype.hasOwnProperty.call(product, key)
                        )
                ) {
                    return res.status(400).json({
                        success: false,
                        message: "Product contains missing or unsupported fields"
                    });
                }

                if (
                    keys.some(key => typeof product[key] !== "string")
                ) {
                    return res.status(400).json({
                        success: false,
                        message: "Product fields must contain plain text values"
                    });
                }

                const productName = product.name.trim();
                const description = product.description === undefined
                    ? null
                    : product.description.trim() || null;
                const priceText = product.price.trim();
                const stockText = product.stock_quantity.trim();
                const categoryText = product.category_id.trim();
                const imageUrl = product.image_url === undefined
                    ? null
                    : product.image_url.trim() || null;

                if (
                    productName.length < 2 ||
                    productName.length > 200
                ) {
                    return res.status(400).json({
                        success: false,
                        message: "Product name must be between 2 and 200 characters"
                    });
                }

                if (
                    description !== null &&
                    description.length > 10000
                ) {
                    return res.status(400).json({
                        success: false,
                        message: "Description must not exceed 10000 characters"
                    });
                }

                if (
                    !/^\d+(\.\d{1,2})?$/.test(priceText) ||
                    !Number.isFinite(Number(priceText)) ||
                    Number(priceText) <= 0 ||
                    Number(priceText) > 99999999.99
                ) {
                    return res.status(400).json({
                        success: false,
                        message: "Invalid product price"
                    });
                }

                if (
                    !/^\d+$/.test(stockText) ||
                    !Number.isSafeInteger(Number(stockText))
                ) {
                    return res.status(400).json({
                        success: false,
                        message: "Invalid stock quantity"
                    });
                }

                if (
                    !/^[1-9]\d*$/.test(categoryText) ||
                    !Number.isSafeInteger(Number(categoryText))
                ) {
                    return res.status(400).json({
                        success: false,
                        message: "Invalid category ID"
                    });
                }

                if (!isValidImageUrl(imageUrl)) {
                    return res.status(400).json({
                        success: false,
                        message: "Image URL must be a valid HTTPS URL"
                    });
                }

                validatedProducts.push({
                    product_name: productName,
                    description,
                    price: Number(priceText),
                    stock_quantity: Number(stockText),
                    category_id: Number(categoryText),
                    image_url: imageUrl
                });
            }

            connection = await pool.getConnection();

            await connection.beginTransaction();
            transactionStarted = true;

            const [vendors] = await connection.execute(
                `SELECT v.vendor_id
                FROM VENDORS v
                INNER JOIN USERS u ON v.user_id = u.user_id
                WHERE v.user_id = ?
                    AND v.approval_status = 'APPROVED'
                    AND u.role = 'VENDOR'
                    AND u.is_active = 1
                LIMIT 1`,
                [req.session.user.user_id]
            );

            if (vendors.length === 0) {
                await connection.rollback();
                transactionStarted = false;

                return res.status(403).json({
                    success: false,
                    message: "Active approved vendor account required"
                });
            }

            const categoryIds = [
                ...new Set(validatedProducts.map(product => product.category_id))
            ];

            const placeholders = categoryIds.map(() => "?").join(", ");

            const [categories] = await connection.execute(
                `SELECT category_id
                FROM CATEGORIES
                WHERE is_active = 1
                    AND category_id IN (${placeholders})`,
                categoryIds
            );

            const activeCategoryIds = new Set(
                categories.map(category => Number(category.category_id))
            );

            if (
                categoryIds.some(categoryId =>
                    !activeCategoryIds.has(categoryId)
                )
            ) {
                await connection.rollback();
                transactionStarted = false;

                return res.status(400).json({
                    success: false,
                    message: "One or more categories do not exist or are inactive"
                });
            }

            const importedProducts = [];

            for (const product of validatedProducts) {
                const [result] = await connection.execute(
                    `INSERT INTO PRODUCTS (
                        vendor_id,
                        product_name,
                        description,
                        price,
                        stock_quantity,
                        category_id,
                        image_url
                    ) VALUES (?, ?, ?, ?, ?, ?, ?)`,
                    [
                        vendors[0].vendor_id,
                        product.product_name,
                        product.description,
                        product.price,
                        product.stock_quantity,
                        product.category_id,
                        product.image_url
                    ]
                );

                importedProducts.push({
                    product_id: result.insertId,
                    product_name: product.product_name,
                    product_status: "DRAFT"
                });
            }

            await connection.commit();
            transactionStarted = false;

            return res.status(201).json({
                success: true,
                message: "Catalogue imported successfully",
                imported_count: importedProducts.length,
                products: importedProducts
            });
        } catch (error) {
            if (connection && transactionStarted) {
                try {
                    await connection.rollback();
                } catch (rollbackError) {
                    console.error(
                        "Catalogue rollback error:",
                        rollbackError.code || "UNKNOWN_ERROR"
                    );
                }
            }

            if (error.status === 413 || error.type === "entity.too.large") {
                return res.status(413).json({
                    success: false,
                    message: "XML catalogue exceeds the 64 KB limit"
                });
            }

            console.error(
                "Catalogue import error:",
                error.code || "UNKNOWN_ERROR"
            );

            return res.status(500).json({
                success: false,
                message: "Unable to import catalogue"
            });
        } finally {
            if (connection) {
                connection.release();
            }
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
                `INSERT INTO PRODUCTS (
                    vendor_id,
                    product_name,
                    description,
                    price,
                    stock_quantity,
                    category_id,
                    image_url
                ) VALUES (?, ?, ?, ?, ?, ?, ?)`,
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
                    console.error(
                        "Image cleanup error:",
                        cleanupError.code || "UNKNOWN_ERROR"
                    );
                }
            }

            console.error(
                "Product creation error:",
                error.code || "UNKNOWN_ERROR"
            );

            return res.status(500).json({
                success: false,
                message: "Unable to create product"
            });
        }
    }
);

router.patch(
    "/:productId",
    requireAuth,
    requireRole("VENDOR"),
    async (req, res) => {
        try {
            const rawId = req.params.productId;

            if (
                !/^[1-9]\d*$/.test(rawId) ||
                !Number.isSafeInteger(Number(rawId))
            ) {
                return res.status(400).json({
                    success: false,
                    message: "Invalid product ID"
                });
            }

            const productId = Number(rawId);

            const [vendors] = await pool.execute(
                "SELECT vendor_id FROM VENDORS WHERE user_id = ? AND approval_status = ?",
                [req.session.user.user_id, "APPROVED"]
            );

            if (!vendors.length) {
                return res.status(403).json({
                    success: false,
                    message: "Approved vendor account required"
                });
            }

            const vendorId = vendors[0].vendor_id;

            const [owned] = await pool.execute(
                "SELECT product_id FROM PRODUCTS WHERE product_id = ? AND vendor_id = ?",
                [productId, vendorId]
            );

            if (!owned.length) {
                await logIdorAttempt(req, productId);
                return res.status(404).json({
                    success: false,
                    message: "Product not found"
                });
            }

            const body = req.body || {};

            const allowed = [
                "product_name",
                "description",
                "price",
                "stock_quantity",
                "category_id",
                "image_url"
            ];

            const keys = allowed.filter(key =>
                Object.prototype.hasOwnProperty.call(body, key)
            );

            if (!keys.length) {
                return res.status(400).json({
                    success: false,
                    message: "No editable fields supplied"
                });
            }

            const values = [];

            for (const key of keys) {
                let value = body[key];

                if (key === "product_name") {
                    if (
                        typeof value !== "string" ||
                        !value.trim() ||
                        value.trim().length > 200
                    ) {
                        return res.status(400).json({
                            success: false,
                            message: "Invalid product name"
                        });
                    }

                    value = value.trim();
                }

                if (
                    key === "description" &&
                    value !== null &&
                    typeof value !== "string"
                ) {
                    return res.status(400).json({
                        success: false,
                        message: "Invalid description"
                    });
                }

                if (key === "price") {
                    value = Number(value);

                    if (
                        !Number.isFinite(value) ||
                        value <= 0 ||
                        value > 99999999.99
                    ) {
                        return res.status(400).json({
                            success: false,
                            message: "Invalid price"
                        });
                    }
                }

                if (key === "stock_quantity") {
                    value = Number(value);

                    if (!Number.isSafeInteger(value) || value < 0) {
                        return res.status(400).json({
                            success: false,
                            message: "Invalid stock quantity"
                        });
                    }
                }

                if (key === "category_id") {
                    value = Number(value);

                    if (!Number.isSafeInteger(value) || value <= 0) {
                        return res.status(400).json({
                            success: false,
                            message: "Invalid category ID"
                        });
                    }

                    const [categories] = await pool.execute(
                        "SELECT category_id FROM CATEGORIES WHERE category_id = ? AND is_active = 1",
                        [value]
                    );

                    if (!categories.length) {
                        return res.status(400).json({
                            success: false,
                            message: "Category not found"
                        });
                    }
                }

                if (key === "image_url" && !isValidImageUrl(value)) {
                    return res.status(400).json({
                        success: false,
                        message: "Invalid image URL"
                    });
                }

                values.push(value);
            }

            const assignments = keys.map(key => `${key} = ?`);

            const [result] = await pool.execute(
                `UPDATE PRODUCTS SET ${assignments.join(", ")}
                WHERE product_id = ? AND vendor_id = ?`,
                [...values, productId, vendorId]
            );

            if (!result.affectedRows) {
                return res.status(404).json({
                    success: false,
                    message: "Product not found or unchanged"
                });
            }

            return res.status(200).json({
                success: true,
                message: "Product updated successfully"
            });
        } catch (error) {
            console.error(
                "Vendor product update error:",
                error.code || "UNKNOWN_ERROR"
            );

            return res.status(500).json({
                success: false,
                message: "Unable to update product"
            });
        }
    }
);

module.exports = router;

