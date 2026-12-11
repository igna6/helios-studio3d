// The module's screen. It reaches its own functions with helios.call and hears its program (view.send) and the
// project chosen in Helios with helios.on. Light or dark, and Helios's style, arrive by themselves.
const TEXTS = {
  es: {
    title: "Estudio 3D",
    label: "Nota nueva",
    placeholder: "Escribir una nota",
    add: "Sumar",
    empty: "Este proyecto todavía no tiene notas.",
    noProject: "Elegir un proyecto en Helios.",
  },
  en: {
    title: "3D Studio",
    label: "New note",
    placeholder: "Write a note",
    add: "Add",
    empty: "This project has no notes yet.",
    noProject: "Choose a project in Helios.",
  },
};
const tx = TEXTS[helios.language] ?? TEXTS.es;
const $ = (id) => document.getElementById(id);
let project = helios.project;

document.documentElement.lang = helios.language;
$("title").textContent = tx.title;
$("text-label").textContent = tx.label;
$("text").placeholder = tx.placeholder;
$("add-button").textContent = tx.add;

const when = (iso) => new Date(iso).toLocaleString(helios.language, { dateStyle: "medium", timeStyle: "short" });

function fail(e) {
  $("error").textContent = e instanceof Error ? e.message : String(e);
}

async function show() {
  $("error").textContent = "";
  $("add").hidden = !project;
  const list = $("list");
  if (!project) {
    list.replaceChildren();
    $("empty").textContent = tx.noProject;
    return;
  }
  try {
    const notes = await helios.call("studio3d_list", { id: project });
    list.replaceChildren(
      ...notes.map((n) => {
        const li = document.createElement("li");
        li.className = "note";
        const text = document.createElement("span");
        text.textContent = n.text;
        const at = document.createElement("time");
        at.className = "faint mono";
        at.dateTime = n.at;
        at.textContent = when(n.at);
        li.append(text, at);
        return li;
      }),
    );
    $("empty").textContent = notes.length ? "" : tx.empty;
  } catch (e) {
    fail(e);
  }
}

$("add").addEventListener("submit", async (ev) => {
  ev.preventDefault();
  const text = $("text").value.trim();
  if (!text) return;
  const button = $("add-button");
  button.disabled = true;
  try {
    await helios.call("studio3d_add", { id: project, text });
    $("text").value = "";
  } catch (e) {
    fail(e);
  } finally {
    button.disabled = false;
  }
});

helios.on((e) => {
  if (e.kind === "project") {
    project = e.id;
    show();
  } else if (e.kind === "notes" && e.project === project) {
    show();
  }
});

show();
