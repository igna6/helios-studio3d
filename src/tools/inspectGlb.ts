import fs from 'node:fs';
import path from 'node:path';

export async function inspectGlbModel(filePath: string) {
    const { NodeIO } = await import('@gltf-transform/core');
    const { ALL_EXTENSIONS } = await import('@gltf-transform/extensions');

    const resolvedPath = path.resolve(filePath);
    if (!fs.existsSync(resolvedPath)) {
        throw new Error(`No se encontró el archivo en: ${resolvedPath}`);
    }

    const stats = fs.statSync(resolvedPath);
    const fileSizeMB = (stats.size / (1024 * 1024)).toFixed(2);

    const io = new NodeIO().registerExtensions(ALL_EXTENSIONS);
    const document = await io.read(resolvedPath);
    const root = document.getRoot();

    // 1. Mallas y conteo aproximado de vértices/triángulos
    const meshes = root.listMeshes().map((mesh) => {
        let totalVertices = 0;
        let totalTriangles = 0;

        for (const prim of mesh.listPrimitives()) {
            const pos = prim.getAttribute('POSITION');
            const indices = prim.getIndices();
            if (pos) totalVertices += pos.getCount();
            if (indices) {
                totalTriangles += indices.getCount() / 3;
            } else if (pos) {
                totalTriangles += pos.getCount() / 3;
            }
        }

        return {
            name: mesh.getName() || '(sin nombre)',
            vertices: totalVertices,
            triangles: Math.round(totalTriangles),
        };
    });

    // 2. Animaciones (AnimationClips)
    const animations = root.listAnimations().map((anim) => ({
        name: anim.getName() || '(animación sin nombre)',
        channels: anim.listChannels().length,
    }));

    // 3. Esqueletos / Skins (para personajes o modelos riggeados)
    const skins = root.listSkins().map((skin) => ({
        name: skin.getName() || '(skin sin nombre)',
        jointsCount: skin.listJoints().length,
        jointsSample: skin.listJoints().slice(0, 10).map((j) => j.getName()),
    }));

    // 4. Materiales y Texturas
    const materials = root.listMaterials().map((mat) => mat.getName() || '(material sin nombre)');
    const textures = root.listTextures().map((tex) => ({
        name: tex.getName() || '(textura sin nombre)',
        mimeType: tex.getMimeType(),
        sizeKB: tex.getImage() ? Math.round(tex.getImage()!.byteLength / 1024) : 0,
    }));

    // 5. Jerarquía de nodos principales
    const scenes = root.listScenes().map((scene) => ({
        name: scene.getName() || 'Scene',
        rootNodes: scene.listChildren().map((node) => node.getName() || '(nodo sin nombre)'),
    }));

    return {
        file: path.basename(resolvedPath),
        fileSizeMB: `${fileSizeMB} MB`,
        summary: {
            totalMeshes: meshes.length,
            totalTriangles: meshes.reduce((acc, m) => acc + m.triangles, 0),
            totalAnimations: animations.length,
            totalMaterials: materials.length,
            totalTextures: textures.length,
        },
        scenes,
        meshes,
        animations,
        skins,
        materials,
        textures,
    };
}