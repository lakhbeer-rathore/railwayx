const path = require("node:path");
const express = require("express");
const { getAbsoluteFSPath } = require("swagger-ui-dist");
const { docsCsp } = require("../middleware/security");

const router = express.Router();
const uiAssets = getAbsoluteFSPath();
const docs = path.join(__dirname, "../../public/docs");

router.get("/", docsCsp, (req, res) => res.sendFile("index.html", { root: docs }));
router.get("/init.js", (req, res) => res.sendFile("init.js", { root: docs }));
router.get("/openapi.json", (req, res) => res.sendFile(path.join(__dirname, "../../api/openapi.json")));
router.get("/swagger-ui-bundle.js", (req, res) => res.sendFile("swagger-ui-bundle.js", { root: uiAssets }));
router.get("/swagger-ui.css", (req, res) => res.sendFile("swagger-ui.css", { root: uiAssets }));

module.exports = router;
