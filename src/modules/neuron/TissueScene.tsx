import { OrbitControls } from '@react-three/drei';
import { ThreeEvent, useFrame, useThree } from '@react-three/fiber';
import { useEffect, useMemo, useRef } from 'react';
import * as THREE from 'three';
import { CORTICAL_LAYERS, TISSUE_CLASSES, TissueClassId } from '../../data/tissue';
import { THICKNESS, TissueData, TissuePart, WIDTH, WM_DEPTH, cellOfTriangle } from '../../geometry/tissue/tissueBlock';

export interface TissueView {
  neurons: boolean;
  glia: boolean;
  vessels: boolean;
  whiteMatter: boolean;
  somata: boolean;
  layers: boolean;
  cut: number; // 0..1 fraction of the block removed from the front
  focusClass: TissueClassId | null;
}

export const tissueHover: { current: string | null } = { current: null };

function textSprite(text: string, color = '#cfe8f5', size = 44) {
  const c = document.createElement('canvas');
  const ctx = c.getContext('2d')!;
  ctx.font = `500 ${size}px "IBM Plex Sans", sans-serif`;
  const w = Math.ceil(ctx.measureText(text).width) + 24;
  c.width = w;
  c.height = size + 20;
  ctx.font = `500 ${size}px "IBM Plex Sans", sans-serif`;
  ctx.fillStyle = color;
  ctx.textBaseline = 'middle';
  ctx.fillText(text, 12, c.height / 2);
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  const s = new THREE.Sprite(new THREE.SpriteMaterial({ map: tex, transparent: true, depthWrite: false }));
  s.scale.set((w / c.height) * 6, 6, 1);
  return s;
}

const kindVisible = (cls: TissueClassId, v: TissueView) => {
  const k = TISSUE_CLASSES[cls].kind;
  if (cls === 'vessels') return v.vessels;
  if (cls === 'whiteMatter') return v.whiteMatter;
  if (k === 'glia') return v.glia;
  return v.neurons;
};

function PartMesh({ part, view, clipping, selectedCell, onPick }: { part: TissuePart; view: TissueView; clipping: THREE.Plane[]; selectedCell: number; onPick: (cell: number) => void }) {
  const info = TISSUE_CLASSES[part.cls];
  const mat = useMemo(
    () =>
      new THREE.MeshPhysicalMaterial({
        color: info.color,
        emissive: new THREE.Color(info.color),
        emissiveIntensity: part.cls === 'vessels' ? 0.18 : 0.12,
        roughness: part.cls === 'whiteMatter' ? 0.25 : 0.45,
        clearcoat: part.cls === 'vessels' || part.cls === 'whiteMatter' ? 0.8 : 0.2,
        transparent: true,
      }),
    [info.color, part.cls],
  );
  // highlighted subset (the selected cell)
  const highlight = useMemo(() => {
    const r = part.ranges.find((x) => x.cell === selectedCell);
    if (!r || !part.geometry.index) return null;
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', part.geometry.getAttribute('position'));
    g.setAttribute('normal', part.geometry.getAttribute('normal'));
    g.setIndex(new THREE.BufferAttribute((part.geometry.index.array as Uint32Array).slice(r.start * 3, r.end * 3), 1));
    return g;
  }, [part, selectedCell]);
  const hiMat = useMemo(() => new THREE.MeshBasicMaterial({ color: '#ffffff', transparent: true, opacity: 0.9 }), []);
  useEffect(() => () => mat.dispose(), [mat]);
  useFrame(() => {
    const focused = !view.focusClass || view.focusClass === part.cls;
    const target = part.cls === 'whiteMatter' ? 0.85 : focused ? 1 : 0.07;
    mat.opacity += (target - mat.opacity) * 0.15;
    mat.depthWrite = mat.opacity > 0.6;
    mat.clippingPlanes = clipping;
    hiMat.clippingPlanes = clipping;
  });
  const visible = kindVisible(part.cls, view);
  return (
    <>
      <mesh
        geometry={part.geometry}
        material={mat}
        visible={visible}
        onPointerMove={(e: ThreeEvent<PointerEvent>) => {
          e.stopPropagation();
          const cell = e.faceIndex != null ? cellOfTriangle(part, e.faceIndex) : -1;
          tissueHover.current = cell >= 0 ? info.name : null;
          document.body.style.cursor = 'pointer';
        }}
        onPointerOut={() => {
          tissueHover.current = null;
          document.body.style.cursor = '';
        }}
        onClick={(e: ThreeEvent<MouseEvent>) => {
          if (e.delta > 5 || e.faceIndex == null) return;
          e.stopPropagation();
          onPick(cellOfTriangle(part, e.faceIndex));
        }}
      />
      {highlight && visible && <mesh geometry={highlight} material={hiMat} renderOrder={10} raycast={() => null} />}
    </>
  );
}

function Somata({ data, view, clipping }: { data: TissueData; view: TissueView; clipping: THREE.Plane[] }) {
  const ref = useRef<THREE.InstancedMesh>(null);
  const geo = useMemo(() => new THREE.IcosahedronGeometry(1, 1), []);
  const mat = useMemo(() => new THREE.MeshStandardMaterial({ color: '#5b6d86', emissive: '#16324a', emissiveIntensity: 0.6, roughness: 0.6 }), []);
  useEffect(() => {
    const m = ref.current!;
    const o = new THREE.Object3D();
    data.somata.forEach((s, i) => {
      o.position.copy(s.pos);
      o.scale.set(s.r, s.r * 1.15, s.r);
      o.updateMatrix();
      m.setMatrixAt(i, o.matrix);
    });
    m.instanceMatrix.needsUpdate = true;
  }, [data]);
  useFrame(() => {
    mat.clippingPlanes = clipping;
    mat.opacity = view.focusClass && view.focusClass !== 'somata' ? 0.12 : 1;
    const tr = mat.opacity < 1;
    if (tr !== mat.transparent) {
      mat.transparent = tr;
      mat.depthWrite = !tr;
      mat.needsUpdate = true;
    }
  });
  return <instancedMesh ref={ref} args={[geo, mat, data.somata.length]} visible={view.somata} raycast={() => null} />;
}

function RedBloodCells({ data, view, clipping }: { data: TissueData; view: TissueView; clipping: THREE.Plane[] }) {
  const ref = useRef<THREE.InstancedMesh>(null);
  const geo = useMemo(() => {
    // biconcave-ish disc: a squashed torus filled by a thin centre
    const t = new THREE.TorusGeometry(0.28, 0.12, 8, 16);
    return t;
  }, []);
  const mat = useMemo(() => new THREE.MeshStandardMaterial({ color: '#c0262d', emissive: '#5a0a0e', roughness: 0.4 }), []);
  const phase = useRef(0);
  useFrame((_, dt) => {
    const m = ref.current;
    if (!m) return;
    mat.clippingPlanes = clipping;
    phase.current += dt;
    const o = new THREE.Object3D();
    data.rbc.forEach((r, i) => {
      const off = ((phase.current * 2 + i * 0.37) % 3) - 1.5; // drift along the vessel (illustrative flow)
      o.position.copy(r.pos).addScaledVector(r.dir, off);
      o.quaternion.setFromUnitVectors(new THREE.Vector3(0, 0, 1), r.dir);
      o.updateMatrix();
      m.setMatrixAt(i, o.matrix);
    });
    m.instanceMatrix.needsUpdate = true;
  });
  return <instancedMesh ref={ref} args={[geo, mat, data.rbc.length]} visible={view.vessels} raycast={() => null} />;
}

function LayerGuides({ view }: { view: TissueView }) {
  const group = useMemo(() => {
    const g = new THREE.Group();
    const edges = new THREE.LineSegments(
      new THREE.EdgesGeometry(new THREE.BoxGeometry(WIDTH, THICKNESS + WM_DEPTH, WIDTH)),
      new THREE.LineBasicMaterial({ color: '#2a6f80', transparent: true, opacity: 0.6 }),
    );
    edges.position.y = (THICKNESS - WM_DEPTH) / 2;
    g.add(edges);
    for (const L of CORTICAL_LAYERS) {
      const yTop = THICKNESS * (1 - L.top);
      const yBot = THICKNESS * (1 - L.bottom);
      if (L.top > 0) {
        const plane = new THREE.Mesh(
          new THREE.PlaneGeometry(WIDTH, WIDTH),
          new THREE.MeshBasicMaterial({ color: '#3ee0f0', transparent: true, opacity: 0.035, side: THREE.DoubleSide, depthWrite: false }),
        );
        plane.rotation.x = -Math.PI / 2;
        plane.position.y = yTop;
        g.add(plane);
        const rim = new THREE.LineSegments(
          new THREE.EdgesGeometry(new THREE.PlaneGeometry(WIDTH, WIDTH)),
          new THREE.LineBasicMaterial({ color: '#3ee0f0', transparent: true, opacity: 0.35 }),
        );
        rim.rotation.x = -Math.PI / 2;
        rim.position.y = yTop;
        g.add(rim);
      }
      const label = textSprite(L.id);
      label.position.set(-WIDTH / 2 - 9, (yTop + yBot) / 2, WIDTH / 2);
      g.add(label);
    }
    const wm = textSprite('WM', '#e8eef6');
    wm.position.set(-WIDTH / 2 - 9, -WM_DEPTH / 2, WIDTH / 2);
    g.add(wm);
    const pia = textSprite('pia', '#e5484d');
    pia.position.set(-WIDTH / 2 - 9, THICKNESS + 5, WIDTH / 2);
    g.add(pia);
    // scale bar: 100 µm = 10 units
    const bar = new THREE.Mesh(new THREE.BoxGeometry(10, 0.5, 0.5), new THREE.MeshBasicMaterial({ color: '#ffffff' }));
    bar.position.set(WIDTH / 2 - 5, -WM_DEPTH - 4, WIDTH / 2);
    g.add(bar);
    const barLabel = textSprite('100 µm', '#ffffff', 36);
    barLabel.position.set(WIDTH / 2 - 5, -WM_DEPTH - 8, WIDTH / 2);
    g.add(barLabel);
    // pial surface
    const pial = new THREE.Mesh(
      new THREE.PlaneGeometry(WIDTH, WIDTH),
      new THREE.MeshPhysicalMaterial({ color: '#7a2f3a', transparent: true, opacity: 0.18, side: THREE.DoubleSide, depthWrite: false }),
    );
    pial.rotation.x = -Math.PI / 2;
    pial.position.y = THICKNESS + 1;
    g.add(pial);
    return g;
  }, []);
  group.visible = view.layers;
  return <primitive object={group} />;
}

export function TissueScene({ data, view, selectedCell, onPick }: { data: TissueData; view: TissueView; selectedCell: number; onPick: (cell: number) => void }) {
  const gl = useThree((s) => s.gl);
  const { camera } = useThree();
  useEffect(() => {
    gl.localClippingEnabled = true;
    camera.position.set(175, 150, 245);
    camera.lookAt(0, THICKNESS / 2 - 10, 0);
  }, [gl, camera]);
  const plane = useMemo(() => new THREE.Plane(new THREE.Vector3(0, 0, -1), WIDTH / 2), []);
  const clipping = useMemo(() => [plane], [plane]);
  useFrame(() => {
    plane.constant = WIDTH / 2 - view.cut * WIDTH * 0.95;
  });
  const myelinMat = useMemo(() => new THREE.MeshPhysicalMaterial({ color: '#eef3fa', roughness: 0.15, clearcoat: 1, transparent: true, opacity: 0.85 }), []);
  const footMat = useMemo(() => new THREE.MeshStandardMaterial({ color: '#4ade80', emissive: '#14532d', roughness: 0.5 }), []);
  useFrame(() => {
    myelinMat.clippingPlanes = clipping;
    footMat.clippingPlanes = clipping;
  });

  return (
    <>
      <color attach="background" args={['#04060a']} />
      <fog attach="fog" args={['#04060a', 320, 700]} />
      <ambientLight intensity={0.45} />
      <hemisphereLight args={['#cfefff', '#1a1022', 0.6]} />
      <directionalLight position={[80, 220, 160]} intensity={1.5} />
      <directionalLight position={[-120, 40, -80]} intensity={0.5} color="#8b6cf0" />
      <group onPointerMissed={() => (tissueHover.current = null)}>
        {data.parts.map((p) => (
          <PartMesh key={p.cls} part={p} view={view} clipping={clipping} selectedCell={selectedCell} onPick={onPick} />
        ))}
      </group>
      <mesh geometry={data.myelin} material={myelinMat} visible={view.glia || view.whiteMatter} raycast={() => null} />
      <mesh geometry={data.endfeet} material={footMat} visible={view.glia} raycast={() => null} />
      <Somata data={data} view={view} clipping={clipping} />
      <RedBloodCells data={data} view={view} clipping={clipping} />
      <LayerGuides view={view} />
      <OrbitControls makeDefault enableDamping target={[0, THICKNESS / 2 - 10, 0]} minDistance={8} maxDistance={600} />
    </>
  );
}
