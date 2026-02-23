lucide.createIcons();

const els = {
    fixtureSelector: document.getElementById('fixture-selector'),
    analyzeBtn: document.getElementById('analyze-btn'),
    loading: document.getElementById('loading'),
    dashboard: document.getElementById('dashboard'),
    statValue: document.getElementById('stat-value'),
    statSize: document.getElementById('stat-size'),
    statSizeDesc: document.getElementById('stat-size-desc'),
    statFees: document.getElementById('stat-fees'),
    statFeeRate: document.getElementById('stat-fee-rate'),
    byteLandscape: document.getElementById('byte-landscape'),
    valueFlow: document.getElementById('value-flow'),
    warningsBox: document.getElementById('warnings-box'),
    blockTxsRow: document.getElementById('block-txs-row'),
    blockInfo: document.getElementById('block-info'),
    tabFixture: document.getElementById('tab-fixture'),
    tabPaste: document.getElementById('tab-paste'),
    tabUpload: document.getElementById('tab-upload'),
    panelFixture: document.getElementById('panel-fixture'),
    panelPaste: document.getElementById('panel-paste'),
    panelUpload: document.getElementById('panel-upload'),
    pasteAnalyzeBtn: document.getElementById('paste-analyze-btn'),
    pasteInput: document.getElementById('paste-input'),
    uploadAnalyzeBtn: document.getElementById('upload-analyze-btn'),
    blkFile: document.getElementById('blk-file'),
    revFile: document.getElementById('rev-file'),
    xorFile: document.getElementById('xor-file'),
    singleTxInfoRow: document.getElementById('single-tx-info-row'),
    singleTxInfo: document.getElementById('single-tx-info')
};
let currentTooltip = null;
let lastRenderedBlock = null; // set by renderBlockMode so tx cards can navigate back

function formatBTC(sats) {
    return (sats / 100000000).toLocaleString(undefined, { minimumFractionDigits: 8, maximumFractionDigits: 8 }) + " BTC";
}

async function init() {
    try {
        const res = await fetch('/api/fixtures');
        const data = await res.json();

        const txGroup = document.getElementById('tx-group');
        const blockGroup = document.getElementById('block-group');

        data.transactions.forEach(f => {
            const opt = document.createElement('option');
            opt.value = `tx/${f}`; opt.textContent = f.replace('.json', '');
            txGroup.appendChild(opt);
        });

        data.blocks.forEach(f => {
            const opt = document.createElement('option');
            opt.value = `block/${f}`; opt.textContent = `Block ${f}`;
            blockGroup.appendChild(opt);
        });

        els.analyzeBtn.addEventListener('click', () => {
            const val = els.fixtureSelector.value;
            if (val) analyze(val);
        });

        // Auto load first tx for testing
        if (data.transactions.length > 0) {
            els.fixtureSelector.value = `tx/${data.transactions[0]}`;
        }

        els.tabFixture.addEventListener('click', () => switchTab('fixture'));
        els.tabPaste.addEventListener('click', () => switchTab('paste'));
        els.tabUpload.addEventListener('click', () => switchTab('upload'));

        function switchTab(tab) {
            ['fixture', 'paste', 'upload'].forEach(t => {
                const TabName = t.charAt(0).toUpperCase() + t.slice(1);
                els[`tab${TabName}`].classList.remove('active');
                els[`panel${TabName}`].classList.add('hidden');
                els[`panel${TabName}`].style.display = 'none'; // Ensure it complies with flex
            });
            const activeTabName = tab.charAt(0).toUpperCase() + tab.slice(1);
            els[`tab${activeTabName}`].classList.add('active');
            els[`panel${activeTabName}`].classList.remove('hidden');
            els[`panel${activeTabName}`].style.display = 'flex';
        }

        // Init tabs display
        switchTab('fixture');

        const fileInputs = [
            { el: els.blkFile, lbl: 'lbl-blk' },
            { el: els.revFile, lbl: 'lbl-rev' },
            { el: els.xorFile, lbl: 'lbl-xor' }
        ];

        fileInputs.forEach(fi => {
            if (fi.el) {
                fi.el.addEventListener('change', (e) => {
                    const label = document.getElementById(fi.lbl);
                    if (e.target.files && e.target.files[0]) {
                        label.textContent = e.target.files[0].name;
                        label.style.color = '#fff';
                    }
                });
            }
        });

        els.pasteAnalyzeBtn.addEventListener('click', async () => {
            const raw = els.pasteInput.value.trim();
            if (!raw) return;
            try {
                JSON.parse(raw);
            } catch (e) {
                alert('Invalid JSON. Please paste a valid transaction fixture like:\n{"raw_tx": "02000000...", "prevouts": [...]}');
                return;
            }
            await analyzePost('/api/analyze/tx/raw', raw, 'application/json');
        });

        els.uploadAnalyzeBtn.addEventListener('click', async () => {
            const blk = els.blkFile.files[0];
            const rev = els.revFile.files[0];
            const xor = els.xorFile.files[0];
            if (!blk) return alert("Must provide at least a .blk file");

            const fd = new FormData();
            fd.append('blk', blk);
            if (rev) fd.append('rev', rev);
            if (xor) fd.append('xor', xor);

            await analyzePost('/api/analyze/block/upload', fd, null);
        });

    } catch (e) {
        console.error("Failed to fetch fixtures", e);
    }
}

async function analyzePost(url, payload, contentType) {
    els.loading.classList.remove('hidden');
    els.dashboard.classList.add('hidden');
    els.warningsBox.classList.add('hidden');
    els.blockTxsRow.classList.add('hidden');
    els.singleTxInfoRow.classList.add('hidden');

    try {
        const fetchOpts = { method: 'POST', body: payload };
        if (contentType) fetchOpts.headers = { 'Content-Type': contentType };

        const res = await fetch(url, fetchOpts);
        const data = await res.json();

        if (data.ok === false) {
            alert("Error analyzing: " + JSON.stringify(data.error));
            console.error(data.error);
            els.loading.classList.add('hidden');
            return;
        }

        els.loading.classList.add('hidden');
        els.dashboard.classList.remove('hidden');

        if (data.transactions) {
            renderBlockMode(data);
        } else {
            renderTxMode(data);
        }
    } catch (e) {
        els.loading.classList.add('hidden');
        alert("Processing Error. View Console.");
        console.error(e);
    }
}

async function analyze(pathVal) {
    els.dashboard.classList.add('hidden');
    els.loading.classList.remove('hidden');
    els.warningsBox.classList.add('hidden');
    els.blockTxsRow.classList.add('hidden');
    els.singleTxInfoRow.classList.add('hidden');
    els.byteLandscape.innerHTML = '';
    els.valueFlow.innerHTML = '';

    try {
        const res = await fetch(`/api/analyze/${pathVal}`);
        const data = await res.json();
        els.loading.classList.add('hidden');

        if (!data.ok) {
            alert("Error: " + (data.error ? data.error.message : "Parsing failed"));
            return;
        }

        els.dashboard.classList.remove('hidden');
        renderDashboard(data);
    } catch (e) {
        els.loading.classList.add('hidden');
        alert("Fatal error analyzing fixture.");
    }
}

function renderDashboard(data) {
    if (data.mode === 'block') {
        renderBlockMode(data);
    } else {
        renderTxMode(data);
    }
}


function renderTxMode(tx) {
    els.blockTxsRow.classList.add('hidden');
    els.singleTxInfoRow.classList.remove('hidden');

    // Back button — shown when we drilled in from a block tx list
    const backBtn = lastRenderedBlock ? `
        <button id="back-to-block-btn" style="
            display:inline-flex;align-items:center;gap:0.4rem;
            background:rgba(255,255,255,0.05);
            border:1px solid rgba(255,255,255,0.15);
            color:#a1a1aa;border-radius:8px;
            padding:0.4rem 0.9rem;font-size:0.8rem;
            cursor:pointer;margin-bottom:1rem;
            transition:all 0.2s;
        ">← Back to Block</button>` : '';
    if (backBtn) {
        els.singleTxInfoRow.insertAdjacentHTML('afterbegin', backBtn);
        document.getElementById('back-to-block-btn').addEventListener('click', () => {
            // remove the button then re-render block
            const btn = document.getElementById('back-to-block-btn');
            if (btn) btn.remove();
            renderBlockMode(lastRenderedBlock);
        });
    }
    const outputSats = tx.vout.reduce((acc, out) => acc + (out.value_sats || 0), 0);
    const hasFee = tx.fee_sats !== undefined || tx.is_coinbase;
    const feeSats = tx.is_coinbase ? 0 : (tx.fee_sats !== undefined ? tx.fee_sats : "Unknown");
    const inputSats = feeSats !== "Unknown" ? outputSats + feeSats : "Unknown";

    els.statValue.textContent = formatBTC(outputSats);
    document.getElementById('stat-value-sats').textContent = outputSats.toLocaleString() + " Sats";
    els.statSize.textContent = tx.vbytes.toLocaleString();
    els.statSizeDesc.textContent = `vBytes (${tx.weight} WU)`;
    els.statFees.textContent = feeSats !== "Unknown" ? formatBTC(feeSats) : "Unknown";
    document.getElementById('stat-fees-sats').textContent = feeSats !== "Unknown" ? feeSats.toLocaleString() + " Sats" : "Unknown";
    els.statFeeRate.textContent = tx.is_coinbase ? "0" : (tx.fee_rate_sat_vb !== undefined ? tx.fee_rate_sat_vb : "Unknown");

    // Warns
    if (tx.rbf_signaling || (tx.warnings && tx.warnings.length > 0)) {
        els.warningsBox.classList.remove('hidden');
        const warnCodeMap = {
            "RBF_SIGNALING": "Transaction can be replaced before confirmation",
            "DUST_OUTPUT": "Contains a dust output (tiny amount below minimum threshold)",
            "UNKNOWN_OUTPUT_SCRIPT": "Contains an unrecognized output script type"
        };
        const warnMsgs = tx.warnings ? tx.warnings.map(w => {
            if (typeof w === 'string') return w;
            if (w.message) return w.message;
            return warnCodeMap[w.code] || w.code || JSON.stringify(w);
        }).join(', ') : '';
        els.warningsBox.innerHTML = `⚠️ ${tx.rbf_signaling ? 'RBF Signaling. ' : ''}${warnMsgs}`;
        els.warningsBox.style.color = 'var(--neon-orange)';
    } else {
        els.warningsBox.classList.add('hidden');
    }

    let scriptTypes = new Set();
    tx.vout.forEach(out => {
        if (out.script_type) scriptTypes.add(out.script_type.toUpperCase());
    });

    // ── Technical View HTML ───────────────────────────────────────────────────
    const inputAddrRows = tx.vin.map((v, i) => {
        const id = v.txid ? `${v.txid.slice(0, 10)}…${v.txid.slice(-6)}` : 'Coinbase';
        const addr = (v.prevout && v.prevout.address && v.prevout.address !== 'Unscannable Script') ? v.prevout.address : null;
        const st = v.script_type ? ` <span style="color:#71717a;font-size:0.8em">(${v.script_type.toUpperCase()})</span>` : '';
        const amtStr = (v.prevout && v.prevout.value_sats !== undefined)
            ? `<span style="color:#FF6B6B;float:right">-${v.prevout.value_sats.toLocaleString()} sats</span>`
            : '';
        return `<div style="padding:0.3rem 0;border-bottom:1px solid rgba(255,255,255,0.05);font-family:monospace;font-size:0.82rem">
            <span style="color:#a1a1aa">In #${i}</span>${st}${amtStr}<br/>
            <span style="color:var(--acc-secondary);word-break:break-all">${addr || id}</span>
        </div>`;
    }).join('');

    const outputAddrRows = tx.vout.map((o, i) => {
        const isData = (o.script_type || '').toLowerCase() === 'op_return';
        const addr = (o.address && o.address !== 'Unscannable Script') ? o.address : (isData ? 'Data Storage (no payment)' : 'Unknown Address');
        const st = o.script_type ? ` <span style="color:#71717a;font-size:0.8em">(${o.script_type.toUpperCase()})</span>` : '';
        return `<div style="padding:0.3rem 0;border-bottom:1px solid rgba(255,255,255,0.05);font-family:monospace;font-size:0.82rem">
            <span style="color:#a1a1aa">Out #${i}</span>${st} — <span style="color:var(--neon-green)">${o.value_sats.toLocaleString()} sats</span><br/>
            <span style="color:var(--acc-secondary);word-break:break-all">${addr}</span>
        </div>`;
    }).join('');

    const technicalHTML = `
        <div style="display: grid; grid-template-columns: 1fr 1fr; gap: 2rem; margin-top: 1rem;">
            <div>
                <div class="val-with-info" style="margin-bottom: 0.5rem;"><strong>TXID:</strong> <i data-lucide="info" class="info-icon"></i><span class="tooltip">The unique cryptographic hash identifying this transaction.</span> <span style="font-family: monospace; color: var(--acc-secondary); word-break: break-all; margin-left: 0.25rem;">${tx.txid}</span></div>
                <div class="val-with-info" style="margin-bottom: 0.5rem;"><strong>Inputs:</strong> <i data-lucide="info" class="info-icon"></i><span class="tooltip">Number of previous unspent outputs (UTXOs) being consumed.</span> <span style="color:#fff; margin-left: 0.25rem;">${tx.vin.length}</span></div>
                <div class="val-with-info" style="margin-bottom: 0.5rem;"><strong>Outputs:</strong> <i data-lucide="info" class="info-icon"></i><span class="tooltip">Number of new UTXOs being created.</span> <span style="color:#fff; margin-left: 0.25rem;">${tx.vout.length}</span></div>
            </div>
            <div>
                <div class="val-with-info" style="margin-bottom: 0.5rem;"><strong>Script Types:</strong> <i data-lucide="info" class="info-icon"></i><span class="tooltip">The cryptographic locking scripts used by the outputs (e.g. P2WPKH, P2TR).</span> <span class="badge" style="background: rgba(139, 92, 246, 0.3); border: 1px solid var(--acc-primary); margin-left: 0.25rem;">${Array.from(scriptTypes).join(', ') || 'Unknown'}</span></div>
                <div class="val-with-info" style="margin-bottom: 0.5rem;"><strong>Version:</strong> <i data-lucide="info" class="info-icon"></i><span class="tooltip">Transaction format version (currently 1 or 2).</span> <span style="color:#fff; margin-left: 0.25rem;">${tx.version}</span></div>
                <div class="val-with-info" style="margin-bottom: 0.5rem;"><strong>Locktime:</strong> <i data-lucide="info" class="info-icon"></i><span class="tooltip">Block height or timestamp before which this transaction cannot be included in a block.</span> <span style="color:#fff; margin-left: 0.25rem;">${tx.locktime}</span></div>
            </div>
        </div>
        <div style="display:grid;grid-template-columns:1fr 1fr;gap:2rem;margin-top:1.5rem">
            <div>
                <p style="font-size:0.75rem;text-transform:uppercase;letter-spacing:0.1em;color:#71717a;margin-bottom:0.5rem">Input Addresses</p>
                ${inputAddrRows}
            </div>
            <div>
                <p style="font-size:0.75rem;text-transform:uppercase;letter-spacing:0.1em;color:#71717a;margin-bottom:0.5rem">Output Addresses</p>
                ${outputAddrRows}
            </div>
        </div>
    `;

    // ── Story Mode Helpers ────────────────────────────────────────────────────
    function scriptLabel(type) {
        const t = (type || '').toLowerCase();
        if (t === 'p2wpkh') return 'modern SegWit';
        if (t === 'p2pkh') return 'legacy';
        if (t === 'p2tr') return 'Taproot (newest)';
        if (t === 'p2sh') return 'wrapped script';
        if (t === 'op_return') return 'OP_RETURN (data)';
        return type || 'unknown';
    }

    // hoisted so renderView can call it after DOM is ready
    let buildFlowChart = () => { };

    function buildStoryHTML() {
        const vinLen = tx.vin.length;
        const voutLen = tx.vout.length;

        // ── Section 1: What Happened ──────────────────────────────────────────
        const outputAmounts = tx.vout.map(o => o.value_sats);
        const allEqual = outputAmounts.length > 1 && outputAmounts.every(v => v === outputAmounts[0]);
        let summary;
        if (vinLen === 1 && voutLen === 2) {
            summary = "Someone sent Bitcoin from one wallet. One destination received the payment, and the leftover amount was returned to the sender as change — just like getting coins back after paying with a note.";
        } else if (vinLen >= 2 && voutLen === 2) {
            summary = `The sender gathered funds from ${vinLen} separate wallets and combined them to make this payment. Think of it like emptying multiple pockets to pay for something.`;
        } else if (vinLen === 1 && voutLen > 5) {
            summary = `One wallet funded payments to ${voutLen} different recipients at once — this is common for exchanges or services paying multiple people in a single transaction.`;
        } else if (vinLen > 1 && voutLen === 1) {
            summary = `Funds from ${vinLen} separate wallets were swept into one. This is called consolidation — like combining loose change into a single bill.`;
        } else if (vinLen > 2 && voutLen > 2 && allEqual) {
            summary = "Multiple senders and recipients are mixed together. This pattern is called CoinJoin — a privacy technique where participants combine transactions so no one can tell who paid whom.";
        } else {
            summary = `Money moved from ${vinLen} wallet${vinLen !== 1 ? 's' : ''} to ${voutLen} destination${voutLen !== 1 ? 's' : ''} on the Bitcoin network.`;
        }

        // ── Section 2: Money Flow ─────────────────────────────────────────────
        const inputTypes = tx.vin.map(v => (v.script_type || '').toLowerCase()).filter(Boolean);
        const inputTypeCounts = inputTypes.reduce((acc, t) => { acc[t] = (acc[t] || 0) + 1; return acc; }, {});
        const dominantInputType = Object.keys(inputTypeCounts).sort((a, b) => inputTypeCounts[b] - inputTypeCounts[a])[0] || '';
        const mixedInputTypes = new Set(inputTypes).size > 1;

        // Change heuristic: smallest output matching dominant input type
        const sortedByVal = [...tx.vout].sort((a, b) => a.value_sats - b.value_sats);
        const likelyChange = (voutLen === 2) ? sortedByVal.find(o => (o.script_type || '').toLowerCase() === dominantInputType) : null;

        // D3 flowchart — defined here, called by renderView after DOM is ready
        const flowId = 'story-flow-' + Date.now();
        buildFlowChart = function () {
            const container = document.getElementById(flowId);
            if (!container || typeof d3 === 'undefined') return;
            const W = container.clientWidth || 500;
            const rowH = 70;
            const svgH = Math.max(200, Math.max(vinLen, voutLen) * rowH + 100);
            const cx = W / 2;
            const inX = 80, outX = W - 80;

            const svg = d3.select('#' + flowId).append('svg')
                .attr('width', '100%').attr('height', svgH)
                .style('overflow', 'visible');

            // Center TX box
            const boxW = 120, boxH = 36;
            svg.append('rect')
                .attr('x', cx - boxW / 2).attr('y', svgH / 2 - boxH / 2)
                .attr('width', boxW).attr('height', boxH)
                .attr('rx', 8).style('fill', 'rgba(139,92,246,0.2)')
                .style('stroke', 'var(--acc-primary)').style('stroke-width', 1.5);
            svg.append('text').attr('x', cx).attr('y', svgH / 2 + 5)
                .attr('text-anchor', 'middle').style('fill', '#e4e4e7')
                .style('font-size', '11px').style('font-family', 'Inter').text('Bitcoin Transaction');

            // Input nodes
            tx.vin.slice(0, 8).forEach((v, i) => {
                const y = (i + 0.5) * (svgH / Math.min(vinLen, 8));
                const addr = (v.prevout && v.prevout.address && v.prevout.address !== 'Unscannable Script')
                    ? v.prevout.address.slice(0, 8) + '…'
                    : `Wallet ${i + 1}`;
                // Arrow
                svg.append('path').attr('d', `M${inX + 22},${y} C${cx - 60},${y} ${cx - 60},${svgH / 2} ${cx - boxW / 2},${svgH / 2}`)
                    .style('fill', 'none').style('stroke', '#FF6B6B').style('stroke-width', 2).style('opacity', 0.7);
                // Node
                svg.append('circle').attr('cx', inX).attr('cy', y).attr('r', 20)
                    .style('fill', '#141419').style('stroke', '#FF6B6B').style('stroke-width', 1.5);
                svg.append('text').attr('x', inX).attr('y', y + 4)
                    .attr('text-anchor', 'middle').style('fill', '#FF6B6B')
                    .style('font-size', '10px').style('font-family', 'Inter').text(i + 1);
                svg.append('text').attr('x', inX).attr('y', y + 36)
                    .attr('text-anchor', 'middle').style('fill', '#a1a1aa')
                    .style('font-size', '10px').style('font-family', 'Inter').text(addr);
            });
            if (vinLen > 8) {
                svg.append('text').attr('x', inX).attr('y', svgH - 10)
                    .attr('text-anchor', 'middle').style('fill', '#71717a').style('font-size', '10px').text(`+${vinLen - 8} more`);
            }

            // Output nodes
            const realOuts = tx.vout.filter(o => (o.script_type || '').toLowerCase() !== 'op_return');
            const feeOut = feeSats !== 'Unknown' && feeSats > 0;
            const hasFeeNode = feeOut;
            const visOuts = realOuts.slice(0, 7);

            visOuts.forEach((o, i) => {
                const y = (i + 0.5) * (svgH / Math.max(visOuts.length + (hasFeeNode ? 1 : 0), 1));
                const isChange = likelyChange && o === likelyChange;
                const lbl = isChange ? 'Change ↩' : `${(o.value_sats / 1e8).toFixed(5)} BTC`;
                // Arrow
                svg.append('path').attr('d', `M${cx + boxW / 2},${svgH / 2} C${cx + 60},${svgH / 2} ${cx + 60},${y} ${outX - 22},${y}`)
                    .style('fill', 'none').style('stroke', '#00FFA3').style('stroke-width', 2).style('opacity', 0.7);
                // Node
                svg.append('circle').attr('cx', outX).attr('cy', y).attr('r', 20)
                    .style('fill', '#141419').style('stroke', isChange ? '#f59e0b' : '#00FFA3').style('stroke-width', 1.5);
                svg.append('text').attr('x', outX).attr('y', y + 4)
                    .attr('text-anchor', 'middle').style('fill', isChange ? '#f59e0b' : '#00FFA3')
                    .style('font-size', '9px').style('font-family', 'Inter').text(i + 1);
                svg.append('text').attr('x', outX).attr('y', y + 36)
                    .attr('text-anchor', 'middle').style('fill', '#a1a1aa')
                    .style('font-size', '10px').style('font-family', 'Inter').text(lbl);
            });

            // Fee node
            if (hasFeeNode) {
                const feeY = svgH - 30;
                const feeX = cx + boxW / 2 + 60;
                svg.append('path').attr('d', `M${cx + boxW / 2},${svgH / 2} C${feeX - 20},${svgH / 2} ${feeX - 20},${feeY} ${feeX},${feeY}`)
                    .style('fill', 'none').style('stroke', '#FFD166').style('stroke-width', 1.5).style('stroke-dasharray', '4,3').style('opacity', 0.7);
                svg.append('text').attr('x', feeX).attr('y', feeY + 4)
                    .attr('text-anchor', 'middle').style('fill', '#FFD166').style('font-size', '12px').text('⛏');
                svg.append('text').attr('x', feeX).attr('y', feeY + 18)
                    .attr('text-anchor', 'middle').style('fill', '#FFD166').style('font-size', '9px').style('font-family', 'Inter').text('Miner Fee');
            }
        }

        const mixedWarning = mixedInputTypes ? `<p style="color:var(--neon-orange);margin-top:0.75rem;font-size:0.9em">⚠️ This transaction combined funds from different types of wallets. That can make it easier to link the sender's different addresses together.</p>` : '';

        // ── Section 3: Cost ───────────────────────────────────────────────────
        let costHTML = '';
        if (feeSats !== "Unknown" && !tx.is_coinbase) {
            const rate = tx.fee_rate_sat_vb;
            let priorityDesc = '';
            let priorityColor = '';
            if (rate < 5) { priorityDesc = 'a low fee — it may take longer to confirm as miners prefer higher-paying transactions first'; priorityColor = '#a1a1aa'; }
            else if (rate < 20) { priorityDesc = 'a normal fee — this transaction would have been confirmed within a few blocks'; priorityColor = 'var(--neon-green)'; }
            else if (rate < 50) { priorityDesc = 'a high fee — this transaction was likely confirmed in the very next block'; priorityColor = 'var(--neon-yellow)'; }
            else { priorityDesc = 'an urgent fee — miners would have prioritised this immediately'; priorityColor = 'var(--neon-orange)'; }

            let segwitLine = '';
            if (tx.segwit_savings && tx.segwit_savings.savings_pct) {
                segwitLine = `<p style="margin-top:0.6rem;color:#a1a1aa;font-size:0.9em">💡 By using a modern wallet format, the sender reduced their fee by about <strong style="color:#fff">${tx.segwit_savings.savings_pct}%</strong> compared to using an old-style wallet.</p>`;
            }

            costHTML = `
                <p>The sender paid <strong style="color:#fff">${feeSats.toLocaleString()} satoshis</strong> (a tiny fraction of a Bitcoin) as a processing fee to the miner who included this transaction in the blockchain.</p>
                <p style="margin-top:0.5rem">At <strong style="color:#fff">${rate} sat/vB</strong>, this is <span style="color:${priorityColor}">${priorityDesc}</span>.</p>
                ${segwitLine}`;
        } else if (tx.is_coinbase) {
            costHTML = `<p>This is the block reward transaction — it's created by the miner who found the block and doesn't pay any fee. The miner earns newly minted Bitcoin plus the fees collected from all other transactions in the block.</p>`;
        } else {
            costHTML = `<p style="color:#a1a1aa">Fee information isn't available for this transaction — the undo data file wasn't provided.</p>`;
        }

        // ── Section 4: Flags ─────────────────────────────────────────────────
        let flags = [];
        if (tx.rbf_signaling) flags.push("⚠️ RBF Enabled — this transaction could be replaced before confirmation.");
        if (tx.locktime > 0 && tx.locktime_type === 'block_height') flags.push(`🔒 Time-locked until block ${tx.locktime}.`);
        if (tx.locktime > 0 && tx.locktime_type === 'unix_timestamp') flags.push("🔒 Time-locked until a specific date.");
        if (tx.vout.some(o => (o.script_type || '').toLowerCase() === 'op_return')) flags.push("📦 Contains OP_RETURN — data is embedded in this transaction, not a payment.");
        if (mixedInputTypes) flags.push("🔀 Mixed input types detected — links different address types together.");

        const flagsHTML = flags.length > 0
            ? flags.map(f => `<p style="margin:0.3rem 0">${f}</p>`).join('')
            : `<p style="color:var(--neon-green)">✅ No unusual patterns detected.</p>`;

        const sectionStyle = `margin-bottom:1.25rem;padding-bottom:1.25rem;border-bottom:1px solid rgba(255,255,255,0.08)`;
        const headingStyle = `font-size:0.7rem;letter-spacing:0.12em;text-transform:uppercase;color:#a1a1aa;margin-bottom:0.6rem`;

        return `
            <div style="font-size:0.95rem;color:#e4e4e7;line-height:1.7">
                <div style="${sectionStyle}">
                    <p style="${headingStyle}">📖 What Happened</p>
                    <p>${summary}</p>
                </div>
                <div style="${sectionStyle}">
                    <p style="${headingStyle}">💸 Where the Money Came From &amp; Went</p>
                    <div id="${flowId}" style="width:100%;min-height:200px"></div>
                    ${mixedWarning}
                </div>
                <div style="${sectionStyle}">
                    <p style="${headingStyle}">🏷️ Cost</p>
                    ${costHTML}
                </div>
                <div>
                    <p style="${headingStyle}">🚩 Flags</p>
                    ${flagsHTML}
                </div>
            </div>
        `;
    }

    // ── Render Logic (story default, technical details collapsible below) ────
    let techExpanded = false;

    function renderView() {
        const storyCard = `
            <div style="background:rgba(0,0,0,0.4);border:1px solid var(--glass-border);border-radius:12px;padding:1.5rem;margin-top:0.5rem">
                ${buildStoryHTML()}
                <div style="margin-top:1.5rem;padding-top:1rem;border-top:1px solid rgba(255,255,255,0.07)">
                    <button id="tech-toggle-btn" style="
                        background: rgba(255,255,255,0.05);
                        border: 1px solid rgba(255,255,255,0.15);
                        color: #a1a1aa;
                        border-radius: 8px;
                        padding: 0.4rem 1rem;
                        font-size: 0.8rem;
                        cursor: pointer;
                        transition: all 0.2s;
                        width:100%;
                    ">${techExpanded ? '🔼 Hide Technical Details' : '🔧 Show Technical Details'}</button>
                    <div id="tech-details-panel" style="display:${techExpanded ? 'block' : 'none'};margin-top:1rem">
                        ${technicalHTML}
                    </div>
                </div>
            </div>`;

        els.singleTxInfo.innerHTML = storyCard;
        lucide.createIcons();
        // Build D3 flowchart now that the container div is in the DOM
        buildFlowChart();

        document.getElementById('tech-toggle-btn').addEventListener('click', () => {
            techExpanded = !techExpanded;
            renderView();
        });
    }

    renderView();

    renderByteLandscape(tx);
    renderSimpleValueFlow(inputSats, outputSats, feeSats);
}

function renderBlockMode(block) {
    lastRenderedBlock = block; // remember for back-navigation from tx cards
    els.blockTxsRow.classList.remove('hidden');
    els.singleTxInfoRow.classList.add('hidden');

    els.statValue.textContent = formatBTC(block.coinbase.total_output_sats);
    document.getElementById('stat-value-sats').textContent = block.coinbase.total_output_sats.toLocaleString() + " Sats";
    els.statSize.textContent = block.block_stats.total_weight.toLocaleString();
    els.statSizeDesc.textContent = `Weight Units`;
    els.statFees.textContent = formatBTC(block.block_stats.total_fees_sats);
    document.getElementById('stat-fees-sats').textContent = block.block_stats.total_fees_sats.toLocaleString() + " Sats";
    els.statFeeRate.textContent = block.block_stats.avg_fee_rate_sat_vb || "0";
    els.warningsBox.classList.add('hidden');

    // Draw Block landscape
    els.byteLandscape.innerHTML = `
        <div style="text-align:center; width: 100%; color: #e4e4e7;">
            <p style="margin-bottom:1rem; font-family: monospace; color: var(--acc-secondary); font-size: 1.1rem; word-break: break-all;">${block.block_header.block_hash}</p>
            <p style="margin-bottom:0.5rem;"><strong>Transactions:</strong> <span style="color:#fff; font-size:1.5rem;">${block.tx_count.toLocaleString()}</span></p>
            <p><strong>Merkle Root:</strong> <br/><span style="font-family: monospace; font-size:0.9rem;">${block.block_header.merkle_root}</span></p>
        </div>
    `;

    renderSimpleValueFlow(block.block_stats.total_fees_sats * 10, block.coinbase.total_output_sats, block.block_stats.total_fees_sats);

    let asciiCoinbase = '';
    for (let c = 0; c < block.coinbase.coinbase_script_hex.length; c += 2) {
        let ch = parseInt(block.coinbase.coinbase_script_hex.substr(c, 2), 16);
        if (ch >= 32 && ch <= 126) asciiCoinbase += String.fromCharCode(ch);
    }
    let minerMatch = asciiCoinbase.match(/\/([^\/]+)\//);
    let minerName = minerMatch ? minerMatch[1].replace(/mined by /i, '').trim() : 'Unknown';
    // Capitalize the first letter if it's a known string like gbminers
    if (minerName.length > 0) {
        minerName = minerName.charAt(0).toUpperCase() + minerName.slice(1);
    }

    let totalInputValue = 0;
    let totalOutputValue = block.coinbase.total_output_sats || 0;

    // Extract individual transaction values for Median calculation
    let txValues = [];

    block.transactions.forEach(tx => {
        let txInVal = 0;
        let txOutVal = 0;
        tx.vin.forEach(vin => txInVal += (vin.prevout ? vin.prevout.value_sats : 0));
        tx.vout.forEach(vout => txOutVal += (vout.value_sats || 0));

        totalInputValue += txInVal;
        if (tx.vin.length > 0 && tx.vin[0].txid !== "0000000000000000000000000000000000000000000000000000000000000000") {
            totalOutputValue += txOutVal;
            txValues.push(txOutVal);
        }
    });

    // Calculate averages and medians
    txValues.sort((a, b) => a - b);
    let medianValue = txValues.length > 0 ? (txValues.length % 2 !== 0 ? txValues[Math.floor(txValues.length / 2)] : (txValues[txValues.length / 2 - 1] + txValues[txValues.length / 2]) / 2) : 0;
    let avgValue = txValues.length > 0 ? (totalOutputValue - block.coinbase.total_output_sats) / txValues.length : 0;

    // Estimate Capacity (Block Weight / MAX_BLOCK_WEIGHT 4,000,000)
    let capacityPct = ((block.block_stats.total_weight / 4000000) * 100).toFixed(2);

    let totalInputs = block.transactions.reduce((acc, t) => acc + t.vin.length, 0);
    let totalOutputs = block.transactions.reduce((acc, t) => acc + t.vout.length, 0);

    // Fee Stats
    let feeKb = (block.block_stats.total_fees_sats / (block.block_stats.total_weight / 4 / 1000)).toFixed(2);
    let feeKWU = (block.block_stats.total_fees_sats / (block.block_stats.total_weight / 1000)).toFixed(2);

    let sentBTC = totalOutputValue - block.coinbase.total_output_sats;
    let baseReward = block.coinbase.total_output_sats - block.block_stats.total_fees_sats;

    let englishSummary = `<div style="margin-bottom: 2rem; font-size: 1.05rem; color: #e4e4e7; line-height: 1.7; padding: 1.5rem; background: rgba(0,0,0,0.4); border-radius: 12px; border: 1px solid var(--glass-border); box-shadow: inset 0 2px 10px rgba(0,0,0,0.2);">
        A total of <strong style="color: #fff;">${formatBTC(sentBTC)}</strong> <span style="color: #a1a1aa;">(${sentBTC.toLocaleString()} Sat)</span> were sent in the block with the average transaction being <strong style="color: #fff;">${formatBTC(avgValue)}</strong> <span style="color: #a1a1aa;">(${Math.round(avgValue).toLocaleString()} Sat)</span>. 
        <strong style="color: var(--acc-primary);">${minerName}</strong> earned a total reward of <strong style="color: var(--neon-green);">${formatBTC(block.coinbase.total_output_sats)}</strong>. 
        The reward consisted of a base reward of <strong style="color: #fff;">${formatBTC(baseReward)}</strong> with an additional <strong style="color: var(--neon-yellow);">${formatBTC(block.block_stats.total_fees_sats)}</strong> reward paid as fees of the <strong style="color: #fff;">${block.transactions.length.toLocaleString()}</strong> transactions which were included in the block.
    </div>`;

    els.blockInfo.innerHTML = englishSummary + `
        <div style="display: grid; grid-template-columns: 1fr 1fr; gap: 2rem; border-bottom: 1px solid var(--glass-border); padding-bottom: 1.5rem; margin-bottom: 1.5rem;">
            <div>
                <p style="margin-bottom: 0.75rem;"><strong>Miner:</strong> <span style="color: var(--acc-primary); font-size: 1.1em;">${minerName}</span></p>
                <div style="display: grid; grid-template-columns: 1fr 1fr; gap: 0.5rem; font-size: 0.9em; color: #a1a1aa;">
                   <div class="val-with-info"><strong>Capacity:</strong> <i data-lucide="info" class="info-icon"></i><div class="tooltip">Percentage of the maximum block weight limit (4,000,000 WU) used.</div> <span style="color:#fff; margin-left: 0.25rem;">${capacityPct}%</span></div>
                   <div class="val-with-info"><strong>Size:</strong> <i data-lucide="info" class="info-icon"></i><div class="tooltip">Total disk size of the raw block file in bytes.</div> <span style="color:#fff; margin-left: 0.25rem;">${(block.block_stats.total_weight / 4).toLocaleString()} B</span></div>
                   <div class="val-with-info"><strong>Weight:</strong> <i data-lucide="info" class="info-icon"></i><div class="tooltip">Weight Units (WU), factoring in the SegWit discount where witness data costs less.</div> <span style="color:#fff; margin-left: 0.25rem;">${block.block_stats.total_weight.toLocaleString()} WU</span></div>
                   <div class="val-with-info"><strong>Version:</strong> <i data-lucide="info" class="info-icon"></i><div class="tooltip">The block version number signaling soft fork support.</div> <span style="color:#fff; margin-left: 0.25rem;">${block.block_header.version}</span></div>
                   <div class="val-with-info"><strong>Nonce:</strong> <i data-lucide="info" class="info-icon"></i><div class="tooltip">The random 32-bit number miners change to find a hash below the target.</div> <span style="color:#fff; margin-left: 0.25rem;">${block.block_header.nonce.toLocaleString()}</span></div>
                   <div class="val-with-info"><strong>Bits:</strong> <i data-lucide="info" class="info-icon"></i><div class="tooltip">Target difficulty threshold in compact format.</div> <span style="color:#fff; margin-left: 0.25rem;">${block.block_header.bits}</span></div>
                </div>
            </div>
            <div>
                <p style="margin-bottom: 0.75rem;"><strong>Value Summary</strong></p>
                <div style="display: grid; grid-template-columns: 1fr 1fr; gap: 0.5rem; font-size: 0.9em; color: #a1a1aa;">
                   <div class="val-with-info"><strong>Total BTC:</strong> <i data-lucide="info" class="info-icon"></i><div class="tooltip">Total amount of Bitcoin sent in all outputs, including the coinbase reward.</div> <span style="color:var(--neon-green); margin-left: 0.25rem;">${formatBTC(totalOutputValue)}</span></div>
                   <div class="val-with-info"><strong>Minted:</strong> <i data-lucide="info" class="info-icon"></i><div class="tooltip">Newly created Bitcoin generated by the miner as a reward for this block.</div> <span style="color:var(--neon-yellow); margin-left: 0.25rem;">${formatBTC(block.coinbase.total_output_sats - block.block_stats.total_fees_sats)}</span></div>
                   <div class="val-with-info"><strong>Total Fees:</strong> <i data-lucide="info" class="info-icon"></i><div class="tooltip">Total miner fees collected from all transactions in this block.</div> <span style="color:#fff; margin-left: 0.25rem;">${formatBTC(block.block_stats.total_fees_sats)}</span></div>
                   <div class="val-with-info"><strong>Avg Fee:</strong> <i data-lucide="info" class="info-icon"></i><div class="tooltip">The average fee rate paid across all transactions in the block (satoshis per virtual byte).</div> <span style="color:#fff; margin-left: 0.25rem;">${block.block_stats.avg_fee_rate_sat_vb} sat/vB</span></div>
                   <div class="val-with-info"><strong>Fees / Kb:</strong> <i data-lucide="info" class="info-icon"></i><div class="tooltip">Miner revenue per kilobyte of block space.</div> <span style="color:#fff; margin-left: 0.25rem;">${feeKb} Sats</span></div>
                   <div class="val-with-info"><strong>Fees / kWU:</strong> <i data-lucide="info" class="info-icon"></i><div class="tooltip">Miner revenue per 1,000 weight units (accounting for SegWit discount).</div> <span style="color:#fff; margin-left: 0.25rem;">${feeKWU} Sats</span></div>
                </div>
            </div>
        </div>
        
        <div style="display: grid; grid-template-columns: 1fr 1fr; gap: 2rem; font-size: 0.9em; margin-bottom: 1.5rem;">
             <div>
                 <p style="margin-bottom: 0.5rem; color: #a1a1aa;"><strong>Transaction Aggregates</strong></p>
                 <div style="display: flex; justify-content: space-between; border-bottom: 1px solid rgba(255,255,255,0.05); padding: 0.25rem 0;"><span class="val-with-info">Transactions <i data-lucide="info" class="info-icon"></i><div class="tooltip">Total number of transactions included in this block.</div></span> <span>${block.transactions.length.toLocaleString()}</span></div>
                 <div style="display: flex; justify-content: space-between; border-bottom: 1px solid rgba(255,255,255,0.05); padding: 0.25rem 0;"><span class="val-with-info">Inputs <i data-lucide="info" class="info-icon"></i><div class="tooltip">Total number of inputs (consumed UTXOs) across all transactions.</div></span> <span>${totalInputs.toLocaleString()}</span></div>
                 <div style="display: flex; justify-content: space-between; border-bottom: 1px solid rgba(255,255,255,0.05); padding: 0.25rem 0;"><span class="val-with-info">Outputs <i data-lucide="info" class="info-icon"></i><div class="tooltip">Total number of newly created outputs (UTXOs) across all transactions.</div></span> <span>${totalOutputs.toLocaleString()}</span></div>
             </div>
             <div>
                 <p style="margin-bottom: 0.5rem; color: #a1a1aa;"><strong>Value Distributions</strong></p>
                 <div style="display: flex; justify-content: space-between; border-bottom: 1px solid rgba(255,255,255,0.05); padding: 0.25rem 0;"><span class="val-with-info">Input Value (est) <i data-lucide="info" class="info-icon"></i><div class="tooltip">Total estimated value of all inputs (requires full undo data for precision).</div></span> <span>${formatBTC(totalInputValue)}</span></div>
                 <div style="display: flex; justify-content: space-between; border-bottom: 1px solid rgba(255,255,255,0.05); padding: 0.25rem 0;"><span class="val-with-info">Output Value <i data-lucide="info" class="info-icon"></i><div class="tooltip">Total exact value of all outputs created.</div></span> <span>${formatBTC(totalOutputValue)}</span></div>
                 <div style="display: flex; justify-content: space-between; border-bottom: 1px solid rgba(255,255,255,0.05); padding: 0.25rem 0;"><span class="val-with-info">Average Value <i data-lucide="info" class="info-icon"></i><div class="tooltip">The mean output value per transaction.</div></span> <span>${formatBTC(avgValue)}</span></div>
                 <div style="display: flex; justify-content: space-between; border-bottom: 1px solid rgba(255,255,255,0.05); padding: 0.25rem 0;"><span class="val-with-info">Median Value <i data-lucide="info" class="info-icon"></i><div class="tooltip">The middle output value when all transactions are sorted by output amount.</div></span> <span>${formatBTC(medianValue)}</span></div>
             </div>
        </div>
        
        <p><strong>Previous Block:</strong> <span style="font-family: monospace;">${block.block_header.prev_block_hash}</span></p>
        <p style="margin-top: 1rem;"><strong>Coinbase Hex:</strong> <br/><span style="font-family: monospace; word-break: break-all; opacity: 0.6; font-size: 0.8rem;">${block.coinbase.coinbase_script_hex}</span></p>
    `;

    document.getElementById('block-tx-list').innerHTML = `
        <h3 style="margin-bottom: 1rem; color: var(--acc-secondary); display: flex; justify-content: space-between; align-items: center;">
            Transactions
        </h3>
        <div id="tx-cards" style="display: flex; flex-direction: column; gap: 1rem;"></div>
    `;

    const txCards = document.getElementById('tx-cards');

    // Render the advanced tx list (Limit 50 to avoid DOM lag)
    block.transactions.slice(0, 50).forEach((tx, i) => {
        const outValue = tx.vout.reduce((a, b) => a + (b.value_sats || 0), 0);
        const isCoinbase = tx.vin.length === 1 && tx.vin[0].txid === "0000000000000000000000000000000000000000000000000000000000000000";

        let inHTML = `<div class="tx-pane">
            <h4 style="color: #a1a1aa; margin-bottom: 0.5rem;">From</h4>`;

        if (isCoinbase) {
            inHTML += `<div class="addr-row"><span class="badge">Coinbase</span> <span>Block Reward</span></div>`;
        } else {
            tx.vin.slice(0, 3).forEach(vin => {
                inHTML += `<div class="addr-row">
                    <span class="addr">${vin.txid.substring(0, 15)}...</span>
                 </div>`;
            });
            if (tx.vin.length > 3) inHTML += `<div style="color: #a1a1aa; font-size: 0.8rem;">+ ${tx.vin.length - 3} more inputs</div>`;
        }
        inHTML += `</div>`;

        // Outputs
        let outHTML = `<div class="tx-pane">
            <h4 style="color: #a1a1aa; margin-bottom: 0.5rem;">To</h4>`;
        tx.vout.slice(0, 3).forEach(vout => {
            const addrLabel = vout.address && vout.address !== "Unscannable Script" ? vout.address :
                (vout.script_type === "op_return" ? "OP_RETURN Data" : "Unknown Address");
            outHTML += `<div class="addr-row">
                <span class="addr">${addrLabel}</span>
                <span style="color: var(--neon-green);">${formatBTC(vout.value_sats)}</span>
             </div>`;
        });
        if (tx.vout.length > 3) outHTML += `<div style="color: #a1a1aa; font-size: 0.8rem;">+ ${tx.vout.length - 3} more outputs</div>`;
        outHTML += `</div>`;

        const card = document.createElement('div');
        card.className = "advanced-tx-card";
        card.innerHTML = `
            <div class="tx-card-header">
                <div style="display: flex; gap: 1rem; align-items: center;">
                    <span style="background: var(--bg-panel); padding: 0.25rem 0.5rem; border-radius: 4px;">TX ${i}</span>
                    <span style="font-family: monospace; color: var(--acc-secondary);">${tx.txid}</span>
                </div>
                <div style="display: flex; gap: 1rem; align-items: center;">
                    <div style="text-align: right;">
                        <div style="color: var(--neon-green); font-weight: bold;">${formatBTC(outValue)}</div>
                        <div style="font-size: 0.8rem; color: #a1a1aa;">Fee: ${isCoinbase ? '0 Sats' : (tx.fee_sats !== undefined ? tx.fee_sats.toLocaleString() + ' Sats' : 'Unknown')}</div>
                    </div>
                </div>
            </div>
            <div class="tx-card-body">
                ${inHTML}
                <div style="display: flex; align-items: center; justify-content: center; padding: 0 1rem; color: #a1a1aa;">
                   <i data-lucide="arrow-right"></i>
                </div>
                ${outHTML}
            </div>
        `;
        card.style.cursor = 'pointer';
        card.title = 'Click to inspect this transaction';
        card.addEventListener('mouseenter', () => card.style.boxShadow = '0 0 0 1px var(--acc-primary)');
        card.addEventListener('mouseleave', () => card.style.boxShadow = '');
        card.addEventListener('click', () => renderTxMode(tx));
        txCards.appendChild(card);
    });

    // Re-init generic lucide icons for dynamically added ones
    lucide.createIcons();
}

function renderByteLandscape(tx) {
    const container = els.byteLandscape;
    if (!currentTooltip) {
        currentTooltip = document.createElement('div');
        currentTooltip.className = 'byte-tooltip';
        container.appendChild(currentTooltip);
    }

    let parts = [
        { name: 'Version', size: 4, color: '#8B5CF6' },
        { name: 'Inputs', size: tx.vin.length * 41, color: '#FF6B6B' },
        { name: 'Outputs', size: tx.vout.length * 31, color: '#00FFA3' },
        { name: 'Locktime', size: 4, color: '#64748b' }
    ];

    if (tx.is_segwit || tx.segwit) {
        parts.splice(1, 0, { name: 'SegWit Marker', size: 2, color: '#FFD166' });
        const wt = tx.segwit_savings ? tx.segwit_savings.witness_bytes : 10;
        parts.splice(4, 0, { name: 'Witness Data', size: wt, color: '#3B82F6' });
    }

    const totalCalcSize = parts.reduce((a, b) => a + b.size, 0);
    const bar = document.createElement('div');
    bar.className = 'segment-bar';

    parts.forEach(p => {
        const seg = document.createElement('div');
        seg.className = 'seg';
        seg.style.width = `${(p.size / totalCalcSize) * 100}%`;
        seg.style.background = p.color;

        seg.addEventListener('mousemove', (e) => {
            currentTooltip.style.opacity = '1';
            currentTooltip.style.visibility = 'visible';

            const rect = bar.getBoundingClientRect();
            // Offset logic so tooltip doesn't fall off screen
            let leftPos = e.clientX - rect.left + 15;
            if (leftPos > rect.width - 150) leftPos -= 160;

            currentTooltip.style.left = `${leftPos}px`;
            currentTooltip.style.top = `-65px`;
            currentTooltip.innerHTML = `<strong>${p.name}</strong><br/>~${p.size} bytes`;
        });
        seg.addEventListener('mouseleave', () => {
            currentTooltip.style.opacity = '0';
            currentTooltip.style.transform = 'translateY(10px)';
        });

        bar.appendChild(seg);
    });

    container.innerHTML = '';
    container.appendChild(currentTooltip);

    const title = document.createElement('h3');
    title.textContent = "Data Footprint";
    title.style.marginBottom = "1.5rem";
    title.style.width = "100%";
    container.appendChild(title);

    container.appendChild(bar);
}

function renderSimpleValueFlow(inputTotal, outputTotal, fee) {
    const container = els.valueFlow;
    // Get exact dimensions, default if hidden
    const w = container.clientWidth || 500;
    const h = container.clientHeight || 350;

    container.innerHTML = '';
    const svg = d3.select('#value-flow').append('svg').attr('width', '100%').attr('height', '100%');

    const colors = { in: '#FF6B6B', out: '#00FFA3', fee: '#FFD166' };

    const nodes = [
        { id: 'Inputs', x: 80, y: h / 2, label: 'Inputs', value: inputTotal !== "Unknown" ? formatBTC(inputTotal) : "Unknown" },
        { id: 'TX', x: w / 2, y: h / 2, label: 'Tx Engine', value: '' },
        { id: 'Outputs', x: w - 80, y: h / 2 - 60, label: 'Outputs', value: formatBTC(outputTotal) },
        { id: 'Fees', x: w - 80, y: h / 2 + 60, label: 'Network Fee', value: fee !== "Unknown" ? formatBTC(fee) : "Unknown" }
    ];

    const drawLink = (sx, sy, tx, ty, color, width) => {
        svg.append('path')
            .attr('class', 'link')
            .attr('d', `M${sx},${sy} C${(sx + tx) / 2},${sy} ${(sx + tx) / 2},${ty} ${tx},${ty} `)
            .style('stroke', color)
            .style('stroke-width', Math.max(3, width));
    };

    // Scale link widths slightly by value (just visual representation)
    drawLink(80, h / 2, w / 2, h / 2, colors.in, 20);
    drawLink(w / 2, h / 2, w - 80, h / 2 - 60, colors.out, 15);
    drawLink(w / 2, h / 2, w - 80, h / 2 + 60, colors.fee, 5);

    const nodeGroups = svg.selectAll('.node')
        .data(nodes).enter()
        .append('g')
        .attr('class', 'node')
        .attr('transform', d => `translate(${d.x}, ${d.y})`);

    nodeGroups.append('circle')
        .attr('r', 16)
        .style('fill', '#141419')
        .style('stroke', '#8B5CF6')
        .style('stroke-width', 2);

    nodeGroups.append('text')
        .attr('y', d => d.id === 'Fees' ? 35 : -35)
        .text(d => d.label)
        .attr('text-anchor', 'middle')
        .style('fill', '#e4e4e7')
        .style('font-family', 'Inter')
        .style('font-size', '14px')
        .style('font-weight', '500');

    nodeGroups.append('text')
        .attr('y', d => d.id === 'Fees' ? 55 : -15)
        .text(d => d.value)
        .attr('text-anchor', 'middle')
        .style('fill', d => d.id === 'Inputs' ? colors.in : (d.id === 'Outputs' ? colors.out : colors.fee))
        .style('font-family', 'Inter')
        .style('font-size', '12px')
        .style('font-weight', 'bold');
}

// Initialize the page synchronously since type="module" is already deferred
init();
