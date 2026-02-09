const ALLOC_GRID = document.getElementById('alloc-grid');
const MODAL = document.getElementById('detail-modal');
let POLL_INTERVAL = null;

// Mock Data for Initial Dev
const MOCK = false;

async function fetchAllocations() {
    try {
        const response = await fetch('/api/allocations');
        const allocs = await response.json();
        renderGrid(allocs);
    } catch (e) {
        console.error("Failed to fetch allocs", e);
    }
}

function renderGrid(allocs) {
    // 1. Mark all existing cards as "untouched"
    const existingCards = new Set(Array.from(ALLOC_GRID.children).map(c => c.id));
    const currentIds = new Set(allocs.map(a => `card-${a.id}`));

    // 2. Remove vanished cards
    existingCards.forEach(id => {
        if (!currentIds.has(id)) {
            const el = document.getElementById(id);
            if (el) el.remove();
        }
    });

    // 3. Update or Create
    allocs.forEach(alloc => {
        const cardId = `card-${alloc.id}`;
        let card = document.getElementById(cardId);

        // Friendly Name Logic
        const shortNode = alloc.node.substring(0, 8); // Could lookup map if we had /nodes
        const cleanName = alloc.name.split('.')[0];

        if (!card) {
            // CREATE NEW
            card = document.createElement('div');
            card.id = cardId;
            card.className = 'card';
            card.onclick = (e) => {
                // Ignore clicks on the Copy ID button
                if (e.target.closest('.copy-id')) return;
                openDetail(alloc);
            };

            card.innerHTML = `
                <div class="card-header">
                    <div class="card-title" title="${alloc.name}">${cleanName}</div>
                    <div class="status-dot ${alloc.status.toLowerCase()}"></div>
                </div>
                <div class="card-meta">
                    <span class="host-badge">HOST: ${shortNode}</span>
                    <span class="copy-id" onclick="copyId('${alloc.id}', this)" title="Copy Alloc ID">${alloc.id.substring(0, 8)}... ⧉</span>
                </div>
                
                <div class="metric-bar-container">
                    <div class="label"><span>CPU</span><span class="val-cpu">--%</span></div>
                    <div class="bar-bg"><div class="bar-fill fill-cpu" style="width: 0%"></div></div>
                </div>
                
                <div class="metric-bar-container">
                    <div class="label"><span>MEM</span><span class="val-mem">-- MB</span></div>
                    <div class="bar-bg"><div class="bar-fill fill-mem" style="width: 0%"></div></div>
                </div>
            `;
            ALLOC_GRID.appendChild(card);

            // Initial stats fetch
            fetchStats(alloc.id).then(stats => updateCardStats(card, stats));
        } else {
            // UPDATE EXISTING (Smart Diff)
            // Just ensure status dot is correct, we don't redraw the whole innerHTML
            const dot = card.querySelector('.status-dot');
            if (dot && !dot.classList.contains(alloc.status.toLowerCase())) {
                dot.className = `status-dot ${alloc.status.toLowerCase()}`;
            }
        }

        fetchStats(alloc.id).then(stats => updateCardStats(card, stats));
    });
}

function copyId(id, element) {
    navigator.clipboard.writeText(id).then(() => {
        const originalText = element.innerText;
        element.style.color = 'var(--accent)';
        element.innerText = 'COPIED!';
        setTimeout(() => {
            element.style.color = '';
            element.innerText = originalText;
        }, 1000);
    });
}


async function fetchStats(allocId) {
    try {
        const res = await fetch(`/api/allocations/${allocId}/stats`);
        if (res.status !== 200) return null;
        return await res.json();
    } catch (e) {
        return null;
    }
}

function updateCardStats(card, stats) {
    if (!stats || !stats.ResourceUsage) return;

    const cpuPct = Math.round(stats.ResourceUsage.CpuStats.Percent);
    const memBytes = stats.ResourceUsage.MemoryStats.RSS;
    const memMB = Math.round(memBytes / 1024 / 1024);

    // Smooth update via CSS transition
    const valCpu = card.querySelector('.val-cpu');
    const fillCpu = card.querySelector('.fill-cpu');
    const valMem = card.querySelector('.val-mem');
    const fillMem = card.querySelector('.fill-mem');

    if (valCpu) valCpu.innerText = `${cpuPct}%`;
    if (fillCpu) fillCpu.style.width = `${Math.min(cpuPct, 100)}%`;

    if (valMem) valMem.innerText = `${memMB} MB`;
    if (fillMem) fillMem.style.width = `${Math.min((memMB / 1024) * 100, 100)}%`; // Assuming 1GB scale
}

function openDetail(alloc) {
    MODAL.classList.remove('hidden');
    document.getElementById('modal-title').innerText = alloc.name;
    const consoleOut = document.getElementById('console-output');
    consoleOut.innerText = `> Loading logs for ${alloc.id}...\n`;

    // Guess task name from job or use default 'server' / 'app' logic if robust logic missing
    // For now we try the Job ID as task name, as is common in single-task groups
    const taskName = alloc.job;

    // Initial Log
    fetchLogs(alloc.id, taskName).then(logs => {
        consoleOut.innerText = logs;
        consoleOut.scrollTop = consoleOut.scrollHeight;
    });

    // Fetch Full Details for Container ID
    fetch(`/api/allocations/${alloc.id}`)
        .then(res => res.json())
        .then(details => {
            const containerIdSpan = document.getElementById('modal-container-id');
            containerIdSpan.style.display = 'none';

            try {
                // Traverse TaskStates to find container ID
                // generic logic: find first task with a container_id
                if (details.TaskStates) {
                    const states = Object.values(details.TaskStates);
                    for (const state of states) {
                        if (state.Events) {
                            // Look backwards from newest event
                            for (let i = state.Events.length - 1; i >= 0; i--) {
                                const evt = state.Events[i];
                                if (evt.Details && evt.Details.container_id) {
                                    const cid = evt.Details.container_id;
                                    containerIdSpan.innerText = `DOCKER: ${cid.substring(0, 8)}...`;
                                    containerIdSpan.onclick = () => copyId(cid, containerIdSpan);
                                    containerIdSpan.style.display = 'inline-block';
                                    return; // Found one
                                }
                            }
                        }
                    }
                }
            } catch (e) {
                console.warn("Could not extract container ID", e);
            }
        });

    // Start Polling Stats & Logs for Detail View
    if (POLL_INTERVAL) clearInterval(POLL_INTERVAL);
    POLL_INTERVAL = setInterval(async () => {
        // Stats
        const stats = await fetchStats(alloc.id);
        if (stats) {
            document.getElementById('cpu-value').innerText = Math.round(stats.ResourceUsage.CpuStats.Percent) + "%";
            document.getElementById('mem-value').innerText = Math.round(stats.ResourceUsage.MemoryStats.RSS / 1024 / 1024) + " MB";
        }
    }, 2000);
}

async function fetchLogs(allocId, taskName) {
    try {
        const res = await fetch(`/api/allocations/${allocId}/logs?task=${taskName}`);
        const json = await res.json();
        return json.data || "No logs available";
    } catch (e) {
        return "Error fetching logs";
    }
}

document.getElementById('close-modal').onclick = () => {
    MODAL.classList.add('hidden');
    if (POLL_INTERVAL) clearInterval(POLL_INTERVAL);
}

// Init
setInterval(fetchAllocations, 5000); // Refresh grid list every 5s
fetchAllocations();
