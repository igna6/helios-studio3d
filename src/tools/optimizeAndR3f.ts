import fs from 'node:fs';
import path from 'node:path';

export interface OptimizeR3fOptions {
  filePath: string;
  outputGlbPath?: string | undefined;
  centerPivot?: boolean | undefined;
  componentName?: string | undefined;
  publicUrlPath?: string | undefined;
}

function toSafeIdentifier(raw: string, fallback: string): string {
  const cleaned = raw.replace(/[^a-zA-Z0-9_$]/g, '_');
  if (!cleaned) return fallback;
  return /^[0-9]/.test(cleaned) ? `_${cleaned}` : cleaned;
}

function toPascalCase(str: string): string {
  return str
    .replace(/[^a-zA-Z0-9]+/g, ' ')
    .trim()
    .split(/\s+/)
    .map((w) => w.charAt(0).toUpperCase() + w.slice(1))
    .join('') || 'Model3D';
}

export async function optimizeAndGenerateR3f(options: OptimizeR3fOptions) {
  const { NodeIO } = await import('@gltf-transform/core');
  const { ALL_EXTENSIONS } = await import('@gltf-transform/extensions');
  const { dedup, prune, weld, center } = await import('@gltf-transform/functions');

  const resolvedInput = path.resolve(options.filePath);
  if (!fs.existsSync(resolvedInput)) {
    throw new Error(`No se encontró el archivo: ${resolvedInput}`);
  }

  const originalSizeKB = Math.round(fs.statSync(resolvedInput).size / 1024);
  const parsedPath = path.parse(resolvedInput);

  const resolvedOutput = options.outputGlbPath
    ? path.resolve(options.outputGlbPath)
    : path.join(parsedPath.dir, `${parsedPath.name}-opt.glb`);

  const io = new NodeIO().registerExtensions(ALL_EXTENSIONS);
  const document = await io.read(resolvedInput);

  // Transformaciones de limpieza y optimización sin pérdida visual
  const transforms = [
    dedup(),   // Elimina accesores, materiales y texturas duplicadas
    weld(),    // Une vértices idénticos para reducir draw/vertex overhead
    prune(),   // Borra nodos, mallas o animaciones huérfanas sin uso
  ];

  if (options.centerPivot) {
    transforms.push(center({ pivot: 'below' })); // Centra X/Z y apoya base en Y=0
  }

  await document.transform(...transforms);
  await io.write(resolvedOutput, document);

  const optimizedSizeKB = Math.round(fs.statSync(resolvedOutput).size / 1024);
  const savedPercent = originalSizeKB > 0
    ? Math.max(0, Math.round(((originalSizeKB - optimizedSizeKB) / originalSizeKB) * 100))
    : 0;

  // Extraer metadata limpia para armar el componente R3F
  const root = document.getRoot();
  const compName = options.componentName || toPascalCase(parsedPath.name);
  const glbUrl = options.publicUrlPath || `/models/${path.basename(resolvedOutput)}`;

  const meshEntries = root.listMeshes().map((mesh, idx) => {
    const rawName = mesh.getName() || `Mesh_${idx}`;
    const mat = mesh.listPrimitives()[0]?.getMaterial();
    const matName = mat?.getName() || '';
    return {
      rawName,
      safeName: toSafeIdentifier(rawName, `Mesh_${idx}`),
      matRawName: matName,
    };
  });

  const animationNames = root
    .listAnimations()
    .map((a, idx) => a.getName() || `Anim_${idx}`);

  // Generar código React Three Fiber listo para producción
  const hasSkins = root.listSkins().length > 0;
  const hasAnimations = animationNames.length > 0;

  const meshesJsx = meshEntries
    .map((m) => {
      const matProp = m.matRawName
        ? `material={materials['${m.matRawName}']}`
        : '';
      return `      {nodes['${m.rawName}'] && (
        <mesh
          name="${m.rawName}"
          geometry={(nodes['${m.rawName}'] as THREE.Mesh).geometry}
          ${matProp}
          castShadow
          receiveShadow
        />
      )}`;
    })
    .join('\n');

  const r3fComponentCode = `import * as THREE from 'three';
import React, { useRef${hasAnimations || hasSkins ? ', useEffect' : ''}${hasSkins ? ', useMemo' : ''} } from 'react';
import { useGLTF${hasAnimations ? ', useAnimations' : ''} } from '@react-three/drei';
import type { ThreeElements } from '@react-three/fiber';
${hasSkins ? `import { SkeletonUtils } from 'three-stdlib';\n` : ''}
${hasAnimations ? `export type ${compName}ActionName = ${animationNames.map((n) => `'${n}'`).join(' | ')};\n` : ''}
export interface ${compName}Props extends ThreeElements['group'] {
  ${hasAnimations ? `activeAnimation?: ${compName}ActionName;` : ''}
}

export function ${compName}({ ${hasAnimations ? 'activeAnimation, ' : ''}...props }: ${compName}Props) {
  const group = useRef<THREE.Group>(null);
  const { scene, nodes, materials${hasAnimations ? ', animations' : ''} } = useGLTF('${glbUrl}');
${hasSkins ? `  const clone = useMemo(() => SkeletonUtils.clone(scene), [scene]);

  useEffect(() => {
    clone.traverse((obj) => {
      if ((obj as THREE.Mesh).isMesh) {
        obj.castShadow = true;
        obj.receiveShadow = true;
      }
    });
  }, [clone]);
` : ''}${hasAnimations ? `  const { actions } = useAnimations(animations, group);

  useEffect(() => {
    if (!activeAnimation || !actions[activeAnimation]) return;
    actions[activeAnimation]?.reset().fadeIn(0.25).play();
    return () => {
      actions[activeAnimation]?.fadeOut(0.25);
    };
  }, [activeAnimation, actions]);
` : ''}
  return (
    <group ref={group} {...props} dispose={null}>
${hasSkins ? '      <primitive object={clone} />' : meshesJsx || '      <primitive object={scene} />'}
    </group>
  );
}

useGLTF.preload('${glbUrl}');
`;

  return {
    optimization: {
      inputFile: resolvedInput,
      outputFile: resolvedOutput,
      originalSizeKB,
      optimizedSizeKB,
      savedPercent: `${savedPercent}%`,
      pivotCenteredAtBase: Boolean(options.centerPivot),
    },
    animationsFound: animationNames,
    r3fComponentTsx: r3fComponentCode,
  };
}