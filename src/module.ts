import { defineModule, defineFunction, s, HeliosError } from "@lutastudios/helios-kit";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { inspectGlbModel } from "./tools/inspectGlb.js";
import { optimizeAndGenerateR3f } from "./tools/optimizeAndR3f.js";

function resolveProjectPath(projectRoot: string, targetPath: string): string {
  return path.isAbsolute(targetPath)
    ? targetPath
    : path.resolve(projectRoot, targetPath);
}

// 1. Auditar archivo .glb / .gltf sin gastar tokens leyendo el binario
const inspectModel = defineFunction({
  name: "studio3d_inspect",
  nameEs: "estudio3d_inspeccionar",
  risk: "reads",
  title: {
    es: "Inspeccionar modelo 3D (.glb/.gltf)",
    en: "Inspect 3D model (.glb/.gltf)",
  },
  description:
    "Inspects a .glb or .gltf asset in the project and returns meshes, triangle counts, materials, textures, bones, and animation clip names without reading raw binary files.",
  input: s.object({
    filePath: s.string({
      description: "Path to the .glb or .gltf file (relative to project root or absolute).",
      minLength: 1,
    }),
  }),
  async run({ filePath }, ctx) {
    try {
      const fullPath = resolveProjectPath(ctx.project!.root, filePath);
      const report = await inspectGlbModel(fullPath);
      ctx.toView({ kind: "inspected", report });
      return report;
    } catch (err: any) {
      throw new HeliosError(err.message);
    }
  },
});

// 2. Optimizar .glb y generar el componente React Three Fiber (.tsx) tipado
const optimizeAndR3f = defineFunction({
  name: "studio3d_optimize_r3f",
  nameEs: "estudio3d_optimizar_r3f",
  risk: "changes",
  title: {
    es: "Optimizar .glb y generar componente R3F",
    en: "Optimize .glb and generate R3F component",
  },
  description:
    "Optimizes a .glb model (dedup, weld, prune, optional base pivot centering) and generates a typed React Three Fiber (.tsx) component with animations and SkeletonUtils support.",
  input: s.object({
    filePath: s.string({
      description: "Input .glb path (relative to project root or absolute).",
      minLength: 1,
    }),
    outputGlbPath: s.optional(
      s.string({ description: "Optional output path for the optimized .glb." })
    ),
    centerPivot: s.optional(
      s.boolean({ description: "If true, centers X/Z and places bottom at Y=0." })
    ),
    componentName: s.optional(
      s.string({ description: "React component name in PascalCase (e.g. HobbitModel)." })
    ),
    publicUrlPath: s.optional(
      s.string({ description: "Public URL used inside useGLTF() (e.g. /models/hobbit-opt.glb)." })
    ),
  }),
  async run(params, ctx) {
    try {
      const root = ctx.project!.root;
      const result = await optimizeAndGenerateR3f({
        ...params,
        filePath: resolveProjectPath(root, params.filePath),
        outputGlbPath: params.outputGlbPath
          ? resolveProjectPath(root, params.outputGlbPath)
          : undefined,
      });
      ctx.toView({ kind: "optimized", result });
      return result;
    } catch (err: any) {
      throw new HeliosError(err.message);
    }
  },
});

// 3. Ejecutar modelado procedural / arreglos / exportación en Blender Headless
const runBlender = defineFunction({
  name: "studio3d_blender_run",
  nameEs: "estudio3d_ejecutar_blender",
  risk: "changes",
  job: true,
  title: {
    es: "Ejecutar script en Blender (headless)",
    en: "Run headless Blender Python script",
  },
  description:
    "Runs a Python (bpy) script in Blender background mode for procedural 3D modeling, pivot/scale fixes, rigging, or exporting .glb assets.",
  input: s.object({
    pythonCode: s.string({
      description: "Valid Python script using bpy.",
      minLength: 1,
    }),
    inputBlendPath: s.optional(
      s.string({ description: "Optional .blend file to open before running the script." })
    ),
  }),
  async run({ pythonCode, inputBlendPath }, ctx) {
    const blenderBin = ctx.programs?.blender;
    if (!blenderBin) {
      throw new HeliosError(
        "Blender no está instalado o no fue autorizado en los permisos del módulo."
      );
    }

    ctx.progress("Preparando script de Blender...", 1, 3);
    const scriptPath = path.join(os.tmpdir(), `helios_3d_${Date.now()}.py`);
    const wrapped = [
      "import bpy, sys, traceback",
      "try:",
      ...pythonCode.split("\n").map((line) => "    " + line),
      "except Exception as e:",
      '    print("HELIOS_BLENDER_ERROR:", e, file=sys.stderr)',
      "    traceback.print_exc(file=sys.stderr)",
      "    sys.exit(1)",
    ].join("\n");

    fs.writeFileSync(scriptPath, wrapped, "utf-8");

    try {
      ctx.progress("Ejecutando Blender en segundo plano...", 2, 3);
      const args = ["--background"];
      if (inputBlendPath) {
        args.push(resolveProjectPath(ctx.project!.root, inputBlendPath));
      }
      args.push("--python", scriptPath);

      const res: any = await ctx.run(blenderBin, args, { cwd: ctx.project!.root });
      const code = res.code ?? res.exitCode ?? res.status ?? 0;
      const out = String(res.out ?? res.stdout ?? "").trim();
      const err = String(res.err ?? res.stderr ?? "").trim();

      if (code !== 0) {
        throw new HeliosError(`Error en Blender:\n${err || out}`);
      }

      ctx.progress("Completado", 3, 3);
      const payload = { success: true, output: out };
      ctx.toView({ kind: "blender_done", payload });
      return payload;
    } finally {
      if (fs.existsSync(scriptPath)) {
        fs.unlinkSync(scriptPath);
      }
    }
  },
});

export default defineModule({
  id: "nacho.studio3d",
  prefix: "studio3d_",
  prefixEs: "estudio3d_",
  title: {
    es: "Estudio 3D",
    en: "3D Studio",
  },
  text: {
    es: "Inspecciona, optimiza y genera modelos 3D con Blender y React Three Fiber.",
    en: "Inspect, optimize, and generate 3D models with Blender and React Three Fiber.",
  },
  permissions: {
    programs: ["blender"],
  },
  functions: [inspectModel, optimizeAndR3f, runBlender],
});