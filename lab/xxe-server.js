const express = require("../app/node_modules/express");
const { spawn } = require("child_process");
const path = require("path");
const { pathToFileURL } = require("url");
const app = express();
const HOST = "127.0.0.1";
const PORT = 4175;
const CANARY = path.resolve(__dirname, "pocs", "xxe", "xxe-canary.txt");
const FILE_URI = pathToFileURL(CANARY).href;
const INTERNAL_URI = "http://127.0.0.1:4180/";

app.post("/xxe-before", express.text({ type: ["application/xml", "text/xml"], limit: "8kb" }), (req, res) => {
    const xml = String(req.body || "");
    const expectedFile = '<!DOCTYPE catalogue [<!ENTITY xxe SYSTEM "' + FILE_URI + '">]>';
  const expectedInternal = '<!DOCTYPE catalogue [<!ENTITY xxe SYSTEM "' + INTERNAL_URI + '">]>';
    if ((!xml.includes(expectedFile) && !xml.includes(expectedInternal)) || !xml.includes("&xxe;") || (xml.match(/<!ENTITY/gi) || []).length !== 1 || (xml.match(/\bSYSTEM\b/gi) || []).length !== 1 || /\bPUBLIC\b/i.test(xml)) {
        return res.status(400).type("text").send("Rejected: fixed local Canary entity only.");
    }
    const ps = [
        '$xml = [Console]::In.ReadToEnd()',
        '$settings = New-Object System.Xml.XmlReaderSettings',
        '$settings.DtdProcessing = [System.Xml.DtdProcessing]::Parse',
        '$settings.XmlResolver = New-Object System.Xml.XmlUrlResolver',
        '$settings.MaxCharactersFromEntities = 4096',
        '$settings.MaxCharactersInDocument = 8192',
        '$reader = [System.Xml.XmlReader]::Create([System.IO.StringReader]::new($xml), $settings)',
        '$doc = New-Object System.Xml.XmlDocument',
        '$doc.XmlResolver = New-Object System.Xml.XmlUrlResolver',
        '$doc.Load($reader)',
        '$node = $doc.SelectSingleNode("//product")',
        'if ($null -eq $node) { throw "Missing product element" }',
        '[Console]::Out.Write($node.InnerText)'
    ].join("; ");
    const encoded = Buffer.from(ps, "utf16le").toString("base64");
    const child = spawn("powershell.exe", ["-NoProfile", "-NonInteractive", "-EncodedCommand", encoded], { windowsHide: true });
    let output = "";
    child.stdout.setEncoding("utf8");
    child.stdout.on("data", chunk => output += chunk);
    child.on("error", () => { if (!res.headersSent) res.status(500).send("Local parser unavailable."); });
    child.on("close", code => {
        if (res.headersSent) return;
        if (code !== 0) return res.status(400).type("text").send("XML parsing failed.");
        res.type("text").send("INTENTIONALLY_VULNERABLE_LAB_BEFORE\n" + output);
    });
    child.stdin.end(xml);
    setTimeout(() => { if (child.exitCode === null) child.kill(); }, 5000);
});
app.listen(PORT, HOST, () => console.log(`Isolated XXE LAB listening at http://${HOST}:${PORT}`));


