"use client";

import React, { useEffect, useRef, useState } from "react";
import * as THREE from "three";
import gsap from "gsap";
import { RotateCcw } from "lucide-react";

type CameraMode = "ENF" | "VAULT";

const SOLID_VERTEX_SHADER = `
  varying vec3 vWorldPosition;
  varying vec3 vNormalWorld;
  void main() {
    vec4 worldPos = modelMatrix * vec4(position, 1.0);
    vWorldPosition = worldPos.xyz;
    vNormalWorld = normalize(mat3(modelMatrix) * normal);
    gl_Position = projectionMatrix * viewMatrix * worldPos;
  }
`;

const SOLID_FRAGMENT_SHADER = `
  uniform vec3 uColor;
  uniform vec3 uScanOrigin;
  uniform float uScanRadius;
  uniform float uScanEnabled;
  uniform float uOpacity;
  varying vec3 vWorldPosition;
  varying vec3 vNormalWorld;

  bool unscanned(vec3 worldPos, float lag) {
    if (uScanEnabled < 0.5) return false;
    float wobble =
      sin(worldPos.y * 1.3 + worldPos.x * 0.9) * 0.14
      + sin(worldPos.z * 1.9 + worldPos.y * 1.1) * 0.08;
    return distance(worldPos, uScanOrigin) > uScanRadius - lag + wobble;
  }

  void main() {
    if (unscanned(vWorldPosition, 0.55)) discard;
    vec3 lightDir = normalize(vec3(0.45, 0.8, 0.6));
    float diff = max(dot(normalize(vNormalWorld), lightDir), 0.0) * 0.45 + 0.65;
    gl_FragColor = vec4(uColor * diff, uOpacity);
    #include <tonemapping_fragment>
    #include <colorspace_fragment>
  }
`;

const WIRE_VERTEX_SHADER = `
  varying vec3 vWorldPosition;
  void main() {
    vec4 worldPos = modelMatrix * vec4(position, 1.0);
    vWorldPosition = worldPos.xyz;
    gl_Position = projectionMatrix * viewMatrix * worldPos;
  }
`;

const WIRE_FRAGMENT_SHADER = `
  uniform vec3 uWireColor;
  uniform vec3 uScanOrigin;
  uniform float uScanRadius;
  uniform float uScanEnabled;
  uniform float uWireOpacity;
  uniform float uRestingOpacity;
  varying vec3 vWorldPosition;

  void main() {
    if (uScanEnabled < 0.5) {
      gl_FragColor = vec4(uWireColor, uRestingOpacity);
      return;
    }
    float dist = distance(vWorldPosition, uScanOrigin);
    if (dist > uScanRadius + 0.45) discard;
    float rim = exp(-pow((dist - uScanRadius) / 0.42, 2.0));
    float trail = smoothstep(uScanRadius, uScanRadius - 1.6, dist);
    float scanAlpha = (rim * 1.45 + trail * 0.35) * uWireOpacity;
    float alpha = max(scanAlpha, uRestingOpacity * trail);
    gl_FragColor = vec4(uWireColor, clamp(alpha, 0.0, 1.0));
  }
`;

export default function ForensicScene3D() {
  const mountRef = useRef<HTMLDivElement>(null);
  const [mode, setMode] = useState<CameraMode>("ENF");
  const [webglFallback, setWebglFallback] = useState(false);
  const [scanTick, setScanTick] = useState(0);

  const modeRef = useRef<CameraMode>("ENF");
  const scanProgressRef = useRef<number>(0);

  useEffect(() => {
    modeRef.current = mode;
  }, [mode]);

  useEffect(() => {
    scanProgressRef.current = 0;
  }, [scanTick]);

  useEffect(() => {
    const container = mountRef.current;
    if (!container) return;

    const reducedMotion = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    if (reducedMotion) {
      scanProgressRef.current = 1;
    }

    let renderer: THREE.WebGLRenderer | null = null;
    try {
      renderer = new THREE.WebGLRenderer({
        antialias: true,
        alpha: true,
        powerPreference: "high-performance",
      });
    } catch {
      setWebglFallback(true);
      return;
    }

    const width = container.clientWidth || 540;
    const height = container.clientHeight || 360;
    renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 1.5));
    renderer.setSize(width, height);
    renderer.outputColorSpace = THREE.SRGBColorSpace;
    container.innerHTML = "";
    container.appendChild(renderer.domElement);

    const scene = new THREE.Scene();
    const camera = new THREE.PerspectiveCamera(38, width / height, 0.1, 100);
    camera.position.set(0.35, 1.25, 6.0);
    camera.lookAt(0, 0.12, -0.2);

    const rootGroup = new THREE.Group();
    scene.add(rootGroup);

    const geometries: THREE.BufferGeometry[] = [];
    const materials: THREE.Material[] = [];

    const scanOrigin = new THREE.Vector3(-3.4, -1.4, -1.0);
    const sharedScanRadius = { value: reducedMotion ? 10.0 : 0.0 };
    const sharedScanEnabled = { value: reducedMotion ? 0.0 : 1.0 };
    const sharedWireOpacity = { value: 1.0 };

    const makeSolidMat = (hex: number, opacity = 1.0) => {
      const mat = new THREE.ShaderMaterial({
        vertexShader: SOLID_VERTEX_SHADER,
        fragmentShader: SOLID_FRAGMENT_SHADER,
        transparent: opacity < 1.0,
        uniforms: {
          uColor: { value: new THREE.Color(hex) },
          uScanOrigin: { value: scanOrigin },
          uScanRadius: sharedScanRadius,
          uScanEnabled: sharedScanEnabled,
          uOpacity: { value: opacity },
        },
      });
      materials.push(mat);
      return mat;
    };

    const makeWireMat = (hex: number, restingOpacity = 0.28) => {
      const mat = new THREE.ShaderMaterial({
        vertexShader: WIRE_VERTEX_SHADER,
        fragmentShader: WIRE_FRAGMENT_SHADER,
        transparent: true,
        depthWrite: false,
        uniforms: {
          uWireColor: { value: new THREE.Color(hex) },
          uScanOrigin: { value: scanOrigin },
          uScanRadius: sharedScanRadius,
          uScanEnabled: sharedScanEnabled,
          uWireOpacity: sharedWireOpacity,
          uRestingOpacity: { value: restingOpacity },
        },
      });
      materials.push(mat);
      return mat;
    };

    // Subtle forensic floor grid
    const gridHelper = new THREE.GridHelper(9, 18, 0xcbd5e1, 0xe2e8f0);
    gridHelper.position.y = -1.05;
    rootGroup.add(gridHelper);
    geometries.push(gridHelper.geometry);
    if (Array.isArray(gridHelper.material)) {
      materials.push(...gridHelper.material);
    } else {
      materials.push(gridHelper.material);
    }

    // 4 Evidence Plates + Paired Wireframe Cages + SHA-256 Ring
    const planeGeo = new THREE.BoxGeometry(1.15, 0.72, 0.03);
    const planeEdges = new THREE.EdgesGeometry(planeGeo);
    geometries.push(planeGeo, planeEdges);

    const planeSolidMat = makeSolidMat(0xf8fafc, 0.88);
    const planeWireMat = makeWireMat(0x1f497d, 0.35);

    const vaultGroup = new THREE.Group();
    vaultGroup.position.set(0, 0.12, -1.25);
    rootGroup.add(vaultGroup);

    const planeOffsets: Array<[number, number, number]> = [
      [-1.75, 0.25, -0.35],
      [-0.6, -0.15, -0.55],
      [0.6, 0.28, -0.55],
      [1.75, -0.12, -0.35],
    ];

    const linkMat = makeWireMat(0x1f497d, 0.32);

    planeOffsets.forEach(([px, py, pz]) => {
      const card = new THREE.Mesh(planeGeo, planeSolidMat);
      card.position.set(px, py, pz);
      card.rotation.y = -px * 0.08;
      vaultGroup.add(card);

      const cage = new THREE.LineSegments(planeEdges, planeWireMat);
      card.add(cage);

      const linkGeo = new THREE.BufferGeometry().setFromPoints([
        new THREE.Vector3(px, py, pz),
        new THREE.Vector3(0, 0.05, 0.55),
      ]);
      geometries.push(linkGeo);
      vaultGroup.add(new THREE.Line(linkGeo, linkMat));
    });

    const ringGeo = new THREE.TorusGeometry(0.46, 0.035, 14, 40);
    const ringWireGeo = new THREE.WireframeGeometry(ringGeo);
    geometries.push(ringGeo, ringWireGeo);

    const shaRing = new THREE.Mesh(ringGeo, makeSolidMat(0x1f497d, 1.0));
    shaRing.position.set(0, 0.05, 0.55);
    shaRing.add(new THREE.LineSegments(ringWireGeo, makeWireMat(0x60a5fa, 0.12)));
    vaultGroup.add(shaRing);

    // 50 Hz ENF Pre-Splice, Post-Splice, and Mains Reference Curves
    const prePts: THREE.Vector3[] = [];
    const postPts: THREE.Vector3[] = [];
    const refPts: THREE.Vector3[] = [];

    for (let i = 0; i <= 32; i++) {
      const t = i / 32;
      const x = -2.6 + t * 2.55;
      const y = 0.05 + 0.28 * Math.sin(t * Math.PI * 2.4) + 0.09 * Math.cos(t * Math.PI * 5.0);
      prePts.push(new THREE.Vector3(x, y, 0.45));
      refPts.push(new THREE.Vector3(x, y + 0.03, 0.25));
    }
    for (let i = 0; i <= 32; i++) {
      const t = i / 32;
      const x = 0.05 + t * 2.55;
      const y = 0.56 + 0.22 * Math.cos(t * Math.PI * 2.8) - 0.1 * Math.sin(t * Math.PI * 5.2);
      postPts.push(new THREE.Vector3(x, y, 0.45));
      refPts.push(new THREE.Vector3(x, y - 0.04, 0.25));
    }

    const preCurve = new THREE.CatmullRomCurve3(prePts);
    const postCurve = new THREE.CatmullRomCurve3(postPts);
    const refCurve = new THREE.CatmullRomCurve3(refPts);

    const preTubeGeo = new THREE.TubeGeometry(preCurve, 56, 0.045, 10, false);
    const postTubeGeo = new THREE.TubeGeometry(postCurve, 56, 0.045, 10, false);
    const refTubeGeo = new THREE.TubeGeometry(refCurve, 84, 0.018, 8, false);
    const preWireGeo = new THREE.EdgesGeometry(preTubeGeo, 20);
    const postWireGeo = new THREE.EdgesGeometry(postTubeGeo, 20);
    geometries.push(preTubeGeo, postTubeGeo, refTubeGeo, preWireGeo, postWireGeo);

    const preMesh = new THREE.Mesh(preTubeGeo, makeSolidMat(0x0e7490, 1.0));
    preMesh.add(new THREE.LineSegments(preWireGeo, makeWireMat(0x2dd4bf, 0.08)));
    rootGroup.add(preMesh);

    const postMesh = new THREE.Mesh(postTubeGeo, makeSolidMat(0xb91c1c, 1.0));
    postMesh.add(new THREE.LineSegments(postWireGeo, makeWireMat(0xf87171, 0.08)));
    rootGroup.add(postMesh);

    rootGroup.add(new THREE.Mesh(refTubeGeo, makeSolidMat(0x94a3b8, 0.65)));

    // Crimson Splice Cut Plane at x = 0.0
    const cutGeo = new THREE.PlaneGeometry(0.035, 1.82);
    const cutWireGeo = new THREE.EdgesGeometry(cutGeo);
    geometries.push(cutGeo, cutWireGeo);
    const cutMat = new THREE.MeshBasicMaterial({
      color: 0xb91c1c,
      transparent: true,
      opacity: 0.78,
      side: THREE.DoubleSide,
    });
    materials.push(cutMat);
    const cutPlane = new THREE.Mesh(cutGeo, cutMat);
    cutPlane.position.set(0, 0.22, 0.45);
    cutPlane.add(new THREE.LineSegments(cutWireGeo, makeWireMat(0xb91c1c, 0.4)));
    rootGroup.add(cutPlane);

    const rotY = gsap.quickTo(rootGroup.rotation, "y", { duration: 0.5, ease: "power2.out" });
    const rotX = gsap.quickTo(rootGroup.rotation, "x", { duration: 0.5, ease: "power2.out" });

    const onPointerMove = (e: PointerEvent) => {
      if (reducedMotion) return;
      const rect = container.getBoundingClientRect();
      const nx = ((e.clientX - rect.left) / rect.width) * 2 - 1;
      const ny = ((e.clientY - rect.top) / rect.height) * 2 - 1;
      rotY(nx * 0.14);
      rotX(ny * 0.08);
    };

    const onResize = () => {
      if (!renderer || !container) return;
      const w = container.clientWidth || 540;
      const h = container.clientHeight || 360;
      camera.aspect = w / h;
      camera.updateProjectionMatrix();
      renderer.setSize(w, h);
    };

    container.addEventListener("pointermove", onPointerMove, { passive: true });
    window.addEventListener("resize", onResize, { passive: true });

    let rafId = 0;
    const timer = new THREE.Timer();
    timer.connect(document);

    const targetCamPos = new THREE.Vector3();
    const scanDuration = 2.6;

    const renderFrame = () => {
      timer.update();
      const dt = Math.min(timer.getDelta(), 0.05);
      const elapsed = timer.getElapsed();

      if (!reducedMotion && scanProgressRef.current < 1) {
        scanProgressRef.current = Math.min(1, scanProgressRef.current + dt / scanDuration);
        const eased = 1 - Math.pow(1 - scanProgressRef.current, 1.35);
        sharedScanRadius.value = eased * 9.5;
        const tFade = Math.max(0, Math.min(1, (scanProgressRef.current - 0.72) / 0.28));
        sharedWireOpacity.value = 1.0 - tFade * tFade * (3 - 2 * tFade);
      } else if (reducedMotion) {
        sharedScanRadius.value = 10.0;
        sharedWireOpacity.value = 0.0;
      }

      if (modeRef.current === "ENF") {
        targetCamPos.set(0.35, 1.25, 6.0);
      } else {
        targetCamPos.set(-0.2, 2.45, 4.9);
      }
      camera.position.lerp(targetCamPos, reducedMotion ? 1 : 0.06);
      camera.lookAt(0, 0.12, -0.2);

      if (!reducedMotion) {
        shaRing.rotation.z = elapsed * 0.32;
        shaRing.rotation.y = Math.sin(elapsed * 0.55) * 0.22;
      }

      renderer?.render(scene, camera);
      rafId = window.requestAnimationFrame(renderFrame);
    };

    renderFrame();

    return () => {
      window.cancelAnimationFrame(rafId);
      container.removeEventListener("pointermove", onPointerMove);
      window.removeEventListener("resize", onResize);
      timer.dispose();
      geometries.forEach((g) => g.dispose());
      materials.forEach((m) => m.dispose());
      renderer?.dispose();
    };
  }, []);

  return (
    <div className="relative flex h-[340px] w-full flex-col overflow-hidden rounded-md border border-slate-300 bg-[#FAFAF8] sm:h-[420px]">
      {/* Precision 8px L-corner registration marks */}
      <span className="pointer-events-none absolute top-1.5 left-1.5 z-10 h-2.5 w-2.5 border-t-2 border-l-2 border-[#1F497D]" />
      <span className="pointer-events-none absolute top-1.5 right-1.5 z-10 h-2.5 w-2.5 border-t-2 border-r-2 border-[#1F497D]" />
      <span className="pointer-events-none absolute bottom-11 left-1.5 z-10 h-2.5 w-2.5 border-b-2 border-l-2 border-[#1F497D]" />
      <span className="pointer-events-none absolute right-1.5 bottom-11 z-10 h-2.5 w-2.5 border-r-2 border-b-2 border-[#1F497D]" />

      {/* Top Instrument Telemetry Strip */}
      <div className="flex items-center justify-between gap-2 border-b border-slate-200 bg-white/90 px-3.5 py-1.5 font-mono text-[10.5px] text-slate-600 tabular-nums">
        <span>ENF-WHU · 100 HZ · r = 0.9489</span>
        <span className="rounded bg-red-50 px-1.5 py-0.5 font-semibold text-red-800">
          SPLICE @ 91.0s
        </span>
      </div>

      {webglFallback ? (
        <div className="flex flex-1 flex-col items-center justify-center p-6 text-center">
          <svg
            viewBox="0 0 420 180"
            className="w-full max-w-md"
            role="img"
            aria-label="50 Hz ENF splice illustration"
          >
            <path d="M20,115 Q80,65 140,105 T205,120" fill="none" stroke="#0e7490" strokeWidth="3.5" />
            <path d="M215,55 Q275,90 335,45 T400,65" fill="none" stroke="#b91c1c" strokeWidth="3.5" />
            <line x1="210" y1="20" x2="210" y2="155" stroke="#b91c1c" strokeDasharray="4 4" strokeWidth="2" />
            <text x="218" y="34" fontSize="11" fontWeight="bold" fill="#b91c1c">
              Splice detected (91.0s)
            </text>
          </svg>
        </div>
      ) : (
        <div
          ref={mountRef}
          className="h-full w-full flex-1"
          aria-label="Interactive 3D wireframe scan of 50 Hz ENF audio splice and SHA-256 linked evidence plates"
        />
      )}

      {/* Bottom Instrument Controls */}
      <div className="flex flex-wrap items-center justify-between gap-2 border-t border-slate-200 bg-white/90 px-3 py-1.5 backdrop-blur-xs">
        <button
          type="button"
          onClick={() => setScanTick((t) => t + 1)}
          className="pressable inline-flex min-h-[30px] items-center gap-1 rounded border border-slate-200 bg-slate-50 px-2 py-1 font-mono text-[11px] font-semibold text-slate-700 hover:bg-slate-100"
        >
          <RotateCcw className="h-3 w-3" />
          Replay scan
        </button>

        <div className="flex items-center gap-1" role="group" aria-label="3D view angle">
          <button
            type="button"
            aria-pressed={mode === "ENF"}
            onClick={() => setMode("ENF")}
            className={`pressable min-h-[30px] rounded px-2.5 py-1 text-[11px] font-semibold ${
              mode === "ENF"
                ? "bg-[#1F497D] text-white"
                : "bg-slate-100 text-slate-700 hover:bg-slate-200"
            }`}
          >
            ENF splice view
          </button>
          <button
            type="button"
            aria-pressed={mode === "VAULT"}
            onClick={() => setMode("VAULT")}
            className={`pressable min-h-[30px] rounded px-2.5 py-1 text-[11px] font-semibold ${
              mode === "VAULT"
                ? "bg-[#1F497D] text-white"
                : "bg-slate-100 text-slate-700 hover:bg-slate-200"
            }`}
          >
            Evidence vault view
          </button>
        </div>
      </div>
    </div>
  );
}
