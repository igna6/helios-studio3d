const listEl = document.getElementById("models-list");
const statusEl = document.getElementById("project-status");
const errorEl = document.getElementById("error");
const detailTitle = document.getElementById("detail-title");
const detailSub = document.getElementById("detail-sub");
const actionsBar = document.getElementById("actions-bar");
const inspectOutput = document.getElementById("inspect-output");
const r3fOutput = document.getElementById("r3f-output");
const r3fCodeEl = document.getElementById("r3f-code");
const chkPivot = document.getElementById("chk-pivot");

const projectId = new URLSearchParams(window.location.search).get("project") || undefined;
let selectedPath = null;
let activeRoot = null;

function setError(err) {
  errorEl.textContent = err ? (err.message || String(err)) : "";
}

function renderReport(report) {
  const s = report.summary;
  const anims = report.animations.length
    ? report.animations.map((a) => `<li>${a.name} (${a.channels} canales)</li>`).join("")
    : "<li>Sin animaciones</li>";

  const meshes = report.meshes
    .map((m) => `<li><strong>${m.name}</strong> — ${m.triangles.toLocaleString()} tris (${m.vertices.toLocaleString()} verts)</li>`)
    .join("");

  inspectOutput.innerHTML = `
    <div class="stats-grid">
      <div class="stat-card"><span>Peso</span><strong>${report.fileSizeMB}</strong></div>
      <div class="stat-card"><span>Triángulos</span><strong>${s.totalTriangles.toLocaleString()}</strong></div>
      <div class="stat-card"><span>Mallas</span><strong>${s.totalMeshes}</strong></div>
      <div class="stat-card"><span>Animaciones</span><strong>${s.totalAnimations}</strong></div>
      <div class="stat-card"><span>Materiales</span><strong>${s.totalMaterials}</strong></div>
    </div>
    <h4>Mallas</h4>
    <ul>${meshes}</ul>
    <h4>Animaciones</h4>
    <ul>${anims}</ul>
  `;
}

async function selectModel(modelPath) {
  const targetPath = activeRoot ? `${activeRoot}/${modelPath}` : modelPath;
  const report = await helios.call("studio3d_inspect", { filePath: targetPath });
  selectedPath = modelPath;
  document.querySelectorAll(".model-item").forEach((el) => {
    el.classList.toggle("active", el.dataset.path === modelPath);
  });

  detailTitle.textContent = modelPath;
  detailSub.textContent = "Inspeccionando geometría y materiales...";
  actionsBar.hidden = false;
  r3fOutput.hidden = true;
  inspectOutput.innerHTML = "";
  setError(null);

  try {
    const report = await helios.call("studio3d_inspect", { filePath: modelPath });
    detailSub.textContent = `Archivo auditado (${report.fileSizeMB})`;
    renderReport(report);
  } catch (err) {
    detailSub.textContent = "Error al leer el modelo.";
    setError(err);
  }
}

async function loadModels() {
  setError(null);
  try {
    const res = await helios.call("studio3d_list", { id: projectId });
    const models = res.models || [];
    activeRoot = res.scannedRoot || null;
    statusEl.textContent = `${models.length} modelo(s) en ${activeRoot || "proyecto"}`;

    if (!models.length) {
      listEl.innerHTML = `<p class="muted">No se encontraron archivos .glb ni .gltf en este proyecto.</p>`;
      return;
    }

    listEl.innerHTML = models
      .map(
        (m) => `
        <button class="model-item ${m.path === selectedPath ? "active" : ""}" data-path="${m.path}">
          <span class="model-path">${m.path}</span>
          <span class="badge">${m.sizeKB} KB</span>
        </button>`
      )
      .join("");

    listEl.querySelectorAll(".model-item").forEach((btn) => {
      btn.addEventListener("click", () => selectModel(btn.dataset.path));
    });
  } catch (err) {
    setError(err);
  }
}

document.getElementById("btn-refresh").addEventListener("click", loadModels);

document.getElementById("btn-optimize").addEventListener("click", async () => {
  if (!selectedPath) return;
  const btn = document.getElementById("btn-optimize");
  btn.disabled = true;
  btn.textContent = "Optimizando...";
  setError(null);

  try {
    const targetPath = activeRoot ? `${activeRoot}/${selectedPath}` : selectedPath;
    const res = await helios.call("studio3d_optimize_r3f", {
      filePath: targetPath,
      centerPivot: chkPivot.checked,
    });
    detailSub.textContent = `Optimizado: ${res.optimization.originalSizeKB} KB → ${res.optimization.optimizedSizeKB} KB (-${res.optimization.savedPercent})`;
    r3fCodeEl.textContent = res.r3fComponentTsx;
    r3fOutput.hidden = false;
    await loadModels();
  } catch (err) {
    setError(err);
  } finally {
    btn.disabled = false;
    btn.textContent = "Optimizar + Generar R3F";
  }
});

document.getElementById("btn-copy").addEventListener("click", async () => {
  const btn = document.getElementById("btn-copy");
  await navigator.clipboard.writeText(r3fCodeEl.textContent);
  btn.textContent = "¡Copiado!";
  setTimeout(() => (btn.textContent = "Copiar código"), 1500);
});

// Sincronización en vivo cuando Claude ejecuta una herramienta desde el chat
helios.on((msg) => {
  if (!msg || !msg.kind) return;
  if (msg.kind === "inspected" && msg.report) {
    renderReport(msg.report);
  } else if (msg.kind === "optimized" || msg.kind === "blender_done") {
    loadModels();
  }
});

loadModels();