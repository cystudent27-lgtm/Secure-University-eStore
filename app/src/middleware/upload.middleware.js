
const multer = require("multer");

const storage = multer.memoryStorage();

const allowedMimeTypes = [
  "image/jpeg",
  "image/png",
  "image/webp"
];

const upload = multer({
  storage,
  limits: {
    fileSize: 5 * 1024 * 1024,
    files: 1
  },
  fileFilter: (req, file, callback) => {
    if (!allowedMimeTypes.includes(file.mimetype)) {
      return callback(
        new Error("Only JPEG, PNG, and WEBP images are allowed.")
      );
    }

    callback(null, true);
  }
});

const uploadProductImage = (req, res, next) => {
  upload.single("image")(req, res, async (error) => {
    if (error) {
      return res.status(400).json({
        success: false,
        message: error.message
      });
    }

    if (!req.file) {
      return next();
    }

    try {
      const { fileTypeFromBuffer } = await import("file-type");
      const detectedType = await fileTypeFromBuffer(req.file.buffer);

      if (!detectedType || !allowedMimeTypes.includes(detectedType.mime)) {
        return res.status(400).json({
          success: false,
          message: "The uploaded file is not a valid JPEG, PNG, or WEBP image."
        });
      }

      req.file.detectedMimeType = detectedType.mime;
      req.file.detectedExtension = detectedType.ext;

      next();
    } catch (validationError) {
      next(validationError);
    }
  });
};

module.exports = uploadProductImage;
