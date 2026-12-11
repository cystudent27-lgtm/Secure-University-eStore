const express = require("express");
const pool = require("../config/database");
const {
    requireAuth,
    requireRole
} = require("../middleware/auth.middleware");

const router = express.Router();

// Get active categories (public)
router.get("/", async (req, res) => {
    try {
        const [categories] = await pool.execute(
            `SELECT category_id, category_name, description
             FROM CATEGORIES
             WHERE is_active = 1
             ORDER BY category_name ASC`
        );

        return res.status(200).json({
            success: true,
            count: categories.length,
            categories
        });
    } catch (error) {
        console.error("Categories retrieval error:", error.code || "UNKNOWN_ERROR");

        return res.status(500).json({
            success: false,
            message: "Unable to retrieve categories"
        });
    }
});

// Get all categories (STORE_ADMIN only)
router.get(
    "/all",
    requireAuth,
    requireRole("STORE_ADMIN"),
    async (req, res) => {
        try {
            const [categories] = await pool.execute(
                `SELECT category_id, category_name, description,
                        is_active, created_at
                 FROM CATEGORIES
                 ORDER BY category_name ASC`
            );

            return res.status(200).json({
                success: true,
                count: categories.length,
                categories
            });
        } catch (error) {
            console.error("All categories error:", error.code || "UNKNOWN_ERROR");

            return res.status(500).json({
                success: false,
                message: "Unable to retrieve categories"
            });
        }
    }
);

// Create a category (STORE_ADMIN only)
router.post(
    "/",
    requireAuth,
    requireRole("STORE_ADMIN"),
    async (req, res) => {
        try {
            const categoryName =
                typeof req.body.category_name === "string"
                    ? req.body.category_name.trim()
                    : "";

            const description =
                typeof req.body.description === "string"
                    ? req.body.description.trim()
                    : null;

            if (categoryName.length < 2 || categoryName.length > 100) {
                return res.status(400).json({
                    success: false,
                    message: "Category name must be between 2 and 100 characters"
                });
            }

            if (description && description.length > 5000) {
                return res.status(400).json({
                    success: false,
                    message: "Description must not exceed 5000 characters"
                });
            }

            const [result] = await pool.execute(
                `INSERT INTO CATEGORIES (category_name, description)
                 VALUES (?, ?)`,
                [categoryName, description]
            );

            return res.status(201).json({
                success: true,
                message: "Category created successfully",
                category: {
                    category_id: result.insertId,
                    category_name: categoryName,
                    description,
                    is_active: 1
                }
            });
        } catch (error) {
            if (error.code === "ER_DUP_ENTRY") {
                return res.status(409).json({
                    success: false,
                    message: "A category with this name already exists"
                });
            }

            console.error("Category creation error:", error.code || "UNKNOWN_ERROR");

            return res.status(500).json({
                success: false,
                message: "Unable to create category"
            });
        }
    }
);
// Update category details (STORE_ADMIN only)
router.patch(
    "/:categoryId",
    requireAuth,
    requireRole("STORE_ADMIN"),
    async (req, res) => {
        const categoryId = Number(req.params.categoryId);

        if (!Number.isSafeInteger(categoryId) || categoryId <= 0) {
            return res.status(400).json({
                success: false,
                message: "Invalid category ID"
            });
        }

        const hasName = req.body.category_name !== undefined;
        const hasDescription = req.body.description !== undefined;

        if (!hasName && !hasDescription) {
            return res.status(400).json({
                success: false,
                message: "At least one field must be provided"
            });
        }

        let categoryName;

        if (hasName) {
            if (typeof req.body.category_name !== "string") {
                return res.status(400).json({
                    success: false,
                    message: "Category name must be a string"
                });
            }

            categoryName = req.body.category_name.trim();

            if (categoryName.length < 2 || categoryName.length > 100) {
                return res.status(400).json({
                    success: false,
                    message: "Category name must be between 2 and 100 characters"
                });
            }
        }

        let description;

        if (hasDescription) {
            if (
                req.body.description !== null &&
                typeof req.body.description !== "string"
            ) {
                return res.status(400).json({
                    success: false,
                    message: "Description must be a string or null"
                });
            }

            description =
                typeof req.body.description === "string"
                    ? req.body.description.trim()
                    : null;

            if (description && description.length > 5000) {
                return res.status(400).json({
                    success: false,
                    message: "Description must not exceed 5000 characters"
                });
            }
        }

        try {
            const [existing] = await pool.execute(
                "SELECT category_id FROM CATEGORIES WHERE category_id = ?",
                [categoryId]
            );

            if (existing.length === 0) {
                return res.status(404).json({
                    success: false,
                    message: "Category not found"
                });
            }

            const updates = [];
            const values = [];

            if (hasName) {
                updates.push("category_name = ?");
                values.push(categoryName);
            }

            if (hasDescription) {
                updates.push("description = ?");
                values.push(description);
            }

            values.push(categoryId);

            await pool.execute(
                `UPDATE CATEGORIES
                 SET ${updates.join(", ")}
                 WHERE category_id = ?`,
                values
            );

            return res.status(200).json({
                success: true,
                message: "Category updated successfully"
            });
        } catch (error) {
            if (error.code === "ER_DUP_ENTRY") {
                return res.status(409).json({
                    success: false,
                    message: "A category with this name already exists"
                });
            }

            console.error("Category update error:", error.code || "UNKNOWN_ERROR");

            return res.status(500).json({
                success: false,
                message: "Unable to update category"
            });
        }
    }
);

// Activate or deactivate a category (STORE_ADMIN only)
router.patch(
    "/:categoryId/status",
    requireAuth,
    requireRole("STORE_ADMIN"),
    async (req, res) => {
        const categoryId = Number(req.params.categoryId);
        const isActive = req.body.is_active;

        if (!Number.isSafeInteger(categoryId) || categoryId <= 0) {
            return res.status(400).json({
                success: false,
                message: "Invalid category ID"
            });
        }

        if (![0, 1, true, false].includes(isActive)) {
            return res.status(400).json({
                success: false,
                message: "is_active must be true, false, 1, or 0"
            });
        }

        try {
            const [result] = await pool.execute(
                `UPDATE CATEGORIES
                 SET is_active = ?
                 WHERE category_id = ?`,
                [isActive ? 1 : 0, categoryId]
            );

            if (result.affectedRows === 0) {
                return res.status(404).json({
                    success: false,
                    message: "Category not found"
                });
            }

            return res.status(200).json({
                success: true,
                message: "Category status updated successfully",
                is_active: isActive ? 1 : 0
            });
        } catch (error) {
            console.error("Category status error:", error.code || "UNKNOWN_ERROR");

            return res.status(500).json({
                success: false,
                message: "Unable to update category status"
            });
        }
    }
);

module.exports = router;