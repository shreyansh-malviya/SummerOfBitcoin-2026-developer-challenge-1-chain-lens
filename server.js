const express = require('express');
const cors = require('cors');
const { exec } = require('child_process');
const path = require('path');
const fs = require('fs');

const multer = require('multer');

const upload = multer({ dest: path.join(__dirname, 'uploads/') });

function enrichWithAddresses(tx) {
    if (!tx || !tx.vout) return tx;
    tx.vout.forEach(out => {
        if (out.script_pubkey_hex) {
            try {
                out.address = bitcoin.address.fromOutputScript(Buffer.from(out.script_pubkey_hex, 'hex'));
            } catch (e) {
                out.address = "Unscannable Script";
            }
        }
    });
    return tx;
}

const app = express();
const PORT = process.env.PORT || 3000;

app.use(cors());
app.use(express.static('public'));
app.use(express.json());

// Health check required by grade_web.sh
app.get('/api/health', (req, res) => {
    res.json({ ok: true });
});

// Endpoint to list available fixtures
app.get('/api/fixtures', (req, res) => {
    try {
        const txFiles = fs.readdirSync(path.join(__dirname, 'fixtures', 'transactions'))
            .filter(f => f.endsWith('.json'))
            .map(f => f.replace('.json', ''));

        const blockFiles = fs.readdirSync(path.join(__dirname, 'fixtures', 'blocks'))
            .filter(f => f.startsWith('blk') && f.endsWith('.dat'))
            .map(f => f.replace('blk', '').replace('.dat', ''));

        res.json({ ok: true, transactions: txFiles, blocks: blockFiles });
    } catch (e) {
        res.status(500).json({ ok: false, error: e.message });
    }
});

// Analyze a transaction
app.get('/api/analyze/tx/:id', (req, res) => {
    const id = req.params.id;
    const fixturePath = path.join(__dirname, 'fixtures', 'transactions', `${id}.json`);

    if (!fs.existsSync(fixturePath)) {
        return res.status(404).json({ ok: false, error: { message: "Transaction fixture not found" } });
    }

    exec(`python3 -m parser.cli ${fixturePath}`, { maxBuffer: 1024 * 1024 * 10 }, (error, stdout, stderr) => {
        if (error && !stdout) {
            console.error(stderr);
            return res.status(500).json({ ok: false, error: { message: error.message } });
        }
        try {
            let data = JSON.parse(stdout);
            data = enrichWithAddresses(data);
            res.json(data);
        } catch (e) {
            console.error(stderr);
            res.status(500).json({ ok: false, error: { message: "Failed to parse Python output" } });
        }
    });
});

// Analyze a block
app.get('/api/analyze/block/:id', (req, res) => {
    const id = req.params.id;
    const blk = path.join(__dirname, 'fixtures', 'blocks', `blk${id}.dat`);
    const rev = path.join(__dirname, 'fixtures', 'blocks', `rev${id}.dat`);
    const xor = path.join(__dirname, 'fixtures', 'blocks', `xor.dat`);

    if (!fs.existsSync(blk)) {
        return res.status(404).json({ ok: false, error: { message: "Block fixture not found" } });
    }

    // Instead of serving the huge JSON live which takes seconds to generate and is MBs in size,
    // let's check if we already have it in out/ (since grade_blocks does this or we can run cli.sh)
    // Actually, let's run it live. It might take 10s but it's fine for the visualizer.
    exec(`python3 -m parser.cli --block ${blk} ${rev} ${xor}`, { maxBuffer: 1024 * 1024 * 50 }, (error, stdout, stderr) => {
        if (error) {
            console.error(stderr);
            // It might have failed or just finished but couldn't output everything to stdout
        }

        try {
            // Find the generated JSON file in out/
            const outFiles = fs.readdirSync(path.join(__dirname, 'out')).filter(f => f.endsWith('.json'));
            // Since we just ran it, sort by modified time
            if (outFiles.length > 0) {
                const latest = outFiles.map(f => ({ file: f, mtime: fs.statSync(path.join(__dirname, 'out', f)).mtime }))
                    .sort((a, b) => b.mtime - a.mtime)[0].file;

                let data = JSON.parse(fs.readFileSync(path.join(__dirname, 'out', latest), 'utf8'));
                if (data.transactions) {
                    data.transactions = data.transactions.map(enrichWithAddresses);
                }
                return res.json(data);
            } else {
                return res.status(500).json({ ok: false, error: { message: "No output generated" } });
            }
        } catch (e) {
            res.status(500).json({ ok: false, error: { message: "Failed to read parsed block JSON" } });
        }
    });
});

// API Health Check
app.get('/api/health', (req, res) => {
    res.json({ ok: true });
});

// Paste Raw Tx Endpoint
app.post('/api/analyze/tx/raw', (req, res) => {
    try {
        const payload = req.body;
        const tempPath = path.join(__dirname, 'uploads', `tx_raw_${Date.now()}.json`);

        // If it's a string, write as is. If an object, stringify.
        let dataToSave = typeof payload === 'string' ? payload : JSON.stringify(payload);
        fs.writeFileSync(tempPath, dataToSave);

        exec(`python3 -m parser.cli ${tempPath}`, { maxBuffer: 1024 * 1024 * 10 }, (error, stdout, stderr) => {
            if (error && !stdout) {
                console.error(stderr);
                if (fs.existsSync(tempPath)) fs.unlinkSync(tempPath);
                return res.status(500).json({ ok: false, error: { message: error.message } });
            }
            try {
                let data = JSON.parse(stdout);
                data = enrichWithAddresses(data);
                res.json(data);
            } catch (e) {
                console.error(stderr);
                res.status(500).json({ ok: false, error: { message: "Failed to parse Python output" } });
            } finally {
                if (fs.existsSync(tempPath)) fs.unlinkSync(tempPath);
            }
        });
    } catch (e) {
        res.status(500).json({ ok: false, error: { message: e.message } });
    }
});

// Upload Block Endpoint
app.post('/api/analyze/block/upload', upload.fields([{ name: 'blk' }, { name: 'rev' }, { name: 'xor' }]), (req, res) => {
    try {
        const blkFile = req.files && req.files['blk'] ? req.files['blk'][0].path : null;
        const revFile = req.files && req.files['rev'] ? req.files['rev'][0].path : null;
        const xorFile = req.files && req.files['xor'] ? req.files['xor'][0].path : null;

        if (!blkFile) {
            return res.status(400).json({ ok: false, error: { message: "Missing blk file" } });
        }

        let cmd = `python3 -m parser.cli --block ${blkFile}`;
        cmd += ` ${revFile ? revFile : 'null'}`;
        cmd += ` ${xorFile ? xorFile : 'null'}`;
        cmd += ` --limit=1`;

        exec(cmd, { maxBuffer: 1024 * 1024 * 50 }, (error, stdout, stderr) => {
            try {
                if (error) {
                    console.error("Backend parser failed:", stderr || error.message);
                    return res.status(500).json({ ok: false, error: { message: "Block parsing failed or timed out" } });
                }

                let data = JSON.parse(stdout);
                if (data.transactions) {
                    data.transactions = data.transactions.map(enrichWithAddresses);
                }
                res.json(data);
            } catch (e) {
                console.error("Failed to parse JSON directly:", e);
                res.status(500).json({ ok: false, error: { message: "Failed to read parsed block JSON" } });
            } finally {
                if (blkFile && fs.existsSync(blkFile)) fs.unlinkSync(blkFile);
                if (revFile && fs.existsSync(revFile)) fs.unlinkSync(revFile);
                if (xorFile && fs.existsSync(xorFile)) fs.unlinkSync(xorFile);
            }
        });
    } catch (e) {
        res.status(500).json({ ok: false, error: { message: e.message } });
    }
});

app.listen(PORT, () => {
    console.log(`http://127.0.0.1:${PORT}`);
});
