const express = require("express");
const router = express.Router();
const purchaseController = require("../controllers/purchaseController");
const authMiddleware = require("../middleware/authMiddleware");

router.use(authMiddleware);
router.post("/add", purchaseController.addPurchase);
router.post("/scan-bill", purchaseController.scanPurchaseBill);
router.get("/", purchaseController.getPurchases);
router.post("/:id/pay", purchaseController.paySupplierDue);
router.put("/update/:id", purchaseController.updatePurchase);
router.delete("/delete/:id", purchaseController.deletePurchase);

module.exports = router;
