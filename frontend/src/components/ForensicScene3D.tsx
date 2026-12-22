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

    // Subtle forensic floor grid (Whispy Blue #cbd5e1 / soft wash #f1f5f9)
    const gridHelper = new THREE.GridHelper(9, 18, 0xbfcfde, 0xeef3f7);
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

    const planeSolidMat = makeSolidMat(0xfffdf7, 0.92);
    const planeWireMat = makeWireMat(0x081825, 0.35);

    const vaultGroup = new THREE.Group();
    vaultGroup.position.set(0, 0.12, -1.25);
    rootGroup.add(vaultGroup);

    const planeOffsets: Array<[number, number, number]> = [
      [-1.75, 0.25, -0.35],
      [-0.6, -0.15, -0.55],
      [0.6, 0.28, -0.55],
      [1.75, -0.12, -0.35],
    ];

    const linkMat = makeWireMat(0x081825, 0.28);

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

    // SHA-256 Ring: Coffee Bean #1a3e6f solid + Whispy Blue #cbd5e1 wireframe
    const shaRing = new THREE.Mesh(ringGeo, makeSolidMat(0x2d120d, 1.0));
    shaRing.position.set(0, 0.05, 0.55);
    shaRing.add(new THREE.LineSegments(ringWireGeo, makeWireMat(0xbfcfde, 0.16)));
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

    // Pre-splice: Deep Blue #0f172a + Whispy Blue #cbd5e1 wire
    const preMesh = new THREE.Mesh(preTubeGeo, makeSolidMat(0x081825, 1.0));
    preMesh.add(new THREE.LineSegments(preWireGeo, makeWireMat(0xbfcfde, 0.12)));
    rootGroup.add(preMesh);

    // Post-splice: Sangria #991b1b
    const postMesh = new THREE.Mesh(postTubeGeo, makeSolidMat(0x940400, 1.0));
    postMesh.add(new THREE.LineSegments(postWireGeo, makeWireMat(0x940400, 0.14)));
    rootGroup.add(postMesh);

    // Mains reference curve: Whispy Blue #cbd5e1
    rootGroup.add(new THREE.Mesh(refTubeGeo, makeSolidMat(0xbfcfde, 0.72)));

    // Sangria Splice Cut Plane at x = 0.0
    const cutGeo = new THREE.PlaneGeometry(0.035, 1.82);
    const cutWireGeo = new THREE.EdgesGeometry(cutGeo);
    geometries.push(cutGeo, cutWireGeo);
    const cutMat = new THREE.MeshBasicMaterial({
      color: 0x940400,
      transparent: true,
      opacity: 0.82,
      side: THREE.DoubleSide,
    });
    materials.push(cutMat);
    const cutPlane = new THREE.Mesh(cutGeo, cutMat);
    cutPlane.position.set(0, 0.22, 0.45);
    cutPlane.add(new THREE.LineSegments(cutWireGeo, makeWireMat(0x940400, 0.42)));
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
    <div className="relative flex h-[340px] w-full flex-col overflow-hidden rounded-lg border border-[#cbd5e1] bg-[#ffffff] sm:h-[420px]">
      {/* Top Instrument Telemetry Strip */}
      <div className="flex items-center justify-between gap-2 border-b border-[#cbd5e1] bg-[#f1f5f9] px-3.5 py-2 font-mono text-[11px] text-[#475569] tabular-nums">
        <span>ENF-WHU · 100 HZ · r = 0.9489</span>
        <span className="rounded border border-[#991b1b] bg-[#fef2f2] px-1.5 py-0.5 font-medium text-[#991b1b]">
          SPLICE @ 91.0 s
        </span>
      </div>

      {webglFallback ? (
        <div className="flex flex-1 flex-col items-center justify-center bg-[#e9edf2] p-6 text-center">
          <svg
            viewBox="0 0 420 180"
            className="w-full max-w-md"
            role="img"
            aria-label="50 Hz ENF splice illustration"
          >
            <path d="M20,115 Q80,65 140,105 T205,120" fill="none" stroke="#0f172a" strokeWidth="3.5" />
            <path d="M215,55 Q275,90 335,45 T400,65" fill="none" stroke="#991b1b" strokeWidth="3.5" />
            <line x1="210" y1="20" x2="210" y2="155" stroke="#991b1b" strokeDasharray="4 4" strokeWidth="2" />
            <text x="218" y="34" fontSize="11" fontWeight="bold" fill="#991b1b">
              Splice detected (91.0 s)
            </text>
          </svg>
        </div>
      ) : (
        <div
          ref={mountRef}
          className="h-full w-full flex-1 bg-[#e9edf2]"
          aria-label="Interactive 3D wireframe scan of 50 Hz ENF audio splice and SHA-256 linked evidence plates"
        />
      )}

      {/* Bottom Instrument Controls */}
      <div className="flex flex-wrap items-center justify-between gap-2 border-t border-[#cbd5e1] bg-[#f1f5f9] px-3 py-2">
        <button
          type="button"
          onClick={() => setScanTick((t) => t + 1)}
          className="pressable inline-flex min-h-[32px] items-center gap-1.5 rounded-md border border-[#cbd5e1] bg-[#ffffff] px-2.5 font-mono text-[11px] font-medium text-[#0f172a] hover:bg-[#e9edf2] hover:text-[#0b0b0b]"
        >
          <RotateCcw className="h-3 w-3" />
          Replay scan
        </button>

        <div className="flex items-center gap-1" role="group" aria-label="3D view angle">
          <button
            type="button"
            aria-pressed={mode === "ENF"}
            onClick={() => setMode("ENF")}
            className={`pressable min-h-[32px] rounded-md px-2.5 text-[11px] font-medium ${
              mode === "ENF"
                ? "bg-[#1a3e6f] text-[#e9edf2]"
                : "border border-[#cbd5e1] bg-[#ffffff] text-[#0f172a] hover:bg-[#e9edf2]"
            }`}
          >
            ENF splice view
          </button>
          <button
            type="button"
            aria-pressed={mode === "VAULT"}
            onClick={() => setMode("VAULT")}
            className={`pressable min-h-[32px] rounded-md px-2.5 text-[11px] font-medium ${
              mode === "VAULT"
                ? "bg-[#1a3e6f] text-[#e9edf2]"
                : "border border-[#cbd5e1] bg-[#ffffff] text-[#0f172a] hover:bg-[#e9edf2]"
            }`}
          >
            Evidence vault view
          </button>
        </div>
      </div>
    </div>
  );
}
