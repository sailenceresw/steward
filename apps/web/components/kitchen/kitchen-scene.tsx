"use client";

import { Canvas, useFrame, useThree } from "@react-three/fiber";
import { RoundedBox } from "@react-three/drei";
import { useEffect, useMemo, useRef, useState, type RefObject } from "react";
import * as THREE from "three";
import { GUARD_ORDER, KITCHEN_STATIONS, type KitchenStation, type KitchenStep } from "@steward/core";

/** Where each station stands on the line, left to right. */
const X: Record<KitchenStation, number> = { counter: -7.2, pass: -4.9, chef: -2.6, guards: 0.6, grill: 3.9, quality: 5.9, bag: 7.9 };
/** Lamps sit in a row centred on the guards station, one per check. */
const LAMP_X = (i: number) => X.guards + (i - (GUARD_ORDER.length - 1) / 2) * 0.45;

type Palette = { panel: string; panel2: string; line: string; text: string; muted: string; accent: string; good: string; warn: string; bad: string; bg: string };

/** Reads the desk's colour tokens, and again whenever the theme changes. */
function usePalette(): Palette {
  const read = (): Palette => {
    const cs = getComputedStyle(document.documentElement);
    const v = (n: string, d: string) => cs.getPropertyValue(n).trim() || d;
    return {
      bg: v("--bg", "#06080c"),
      panel: v("--panel", "#0d121a"),
      panel2: v("--panel-2", "#121925"),
      line: v("--line", "#263142"),
      text: v("--text", "#e6ebf2"),
      muted: v("--muted", "#8b96a8"),
      accent: v("--accent", "#38bdf8"),
      good: v("--good", "#34d399"),
      warn: v("--warn", "#fbbf24"),
      bad: v("--bad", "#fb7185"),
    };
  };
  const [p, setP] = useState<Palette>(read);
  useEffect(() => {
    const mo = new MutationObserver(() => setP(read()));
    mo.observe(document.documentElement, { attributes: true, attributeFilter: ["data-theme", "class", "style"] });
    const mq = matchMedia("(prefers-color-scheme: dark)");
    const on = () => setP(read());
    mq.addEventListener("change", on);
    return () => {
      mo.disconnect();
      mq.removeEventListener("change", on);
    };
  }, []);
  return p;
}

/** A colour between two others, for surfaces that must read in both themes. */
const mix = (a: string, b: string, t: number) => "#" + new THREE.Color(a).lerp(new THREE.Color(b), t).getHexString();

const ease = (t: number) => (t < 0.5 ? 2 * t * t : 1 - (-2 * t + 2) ** 2 / 2);

/** The portion: one tranche travelling down the line. */
function Portion({ step, prev, progress, palette }: { step: KitchenStep | undefined; prev: KitchenStep | undefined; progress: RefObject<number>; palette: Palette }) {
  const ref = useRef<THREE.Mesh>(null);
  const from = prev ? X[prev.station] : X.counter;
  const to = step ? X[step.station] : X.counter;
  useFrame(() => {
    if (!ref.current) return;
    const k = ease(Math.min(1, progress.current * 2.2));
    ref.current.position.x = from + (to - from) * k;
    ref.current.position.y = 1.15 + Math.sin(k * Math.PI) * 0.45;
    ref.current.rotation.y += 0.01;
  });
  const color = step?.tone === "bad" ? palette.bad : step?.tone === "warn" ? palette.warn : step?.tone === "good" ? palette.good : palette.accent;
  return (
    <mesh ref={ref} position={[from, 1.15, 0.2]}>
      <boxGeometry args={[0.42, 0.24, 0.42]} />
      <meshStandardMaterial color={color} flatShading roughness={0.5} />
    </mesh>
  );
}

function Station({ id, active, palette, onPick, children }: { id: KitchenStation; active: boolean; palette: Palette; onPick: (s: KitchenStation) => void; children?: React.ReactNode }) {
  const w = id === "guards" ? 4 : 1.7;
  return (
    <group position={[X[id], 0, 0]}>
      <RoundedBox
        args={[w, 0.9, 1.6]}
        radius={0.08}
        smoothness={2}
        position={[0, 0.45, 0]}
        onClick={(e) => {
          e.stopPropagation();
          onPick(id);
        }}
        onPointerOver={() => (document.body.style.cursor = "pointer")}
        onPointerOut={() => (document.body.style.cursor = "")}
      >
        <meshStandardMaterial color={mix(palette.panel2, palette.text, active ? 0.3 : 0.16)} emissive={active ? palette.accent : "#000000"} emissiveIntensity={active ? 0.35 : 0} roughness={0.8} flatShading />
      </RoundedBox>
      {children}
    </group>
  );
}

/** One lamp per guard: green passed, red stopped the portion, amber could not check, dark not reached. */
function Lamps({ step, palette }: { step: KitchenStep | undefined; palette: Palette }) {
  const lamps = step?.station === "guards" ? step.lamps : null;
  return (
    <group position={[0, 0, 0]}>
      {GUARD_ORDER.map((g, i) => {
        const l = lamps?.find((x) => x.guard === g);
        const color = !l || l.state === "idle" ? palette.line : l.state === "pass" ? palette.good : l.state === "unavailable" ? palette.warn : palette.bad;
        const lit = !!l && l.state !== "idle";
        return (
          <mesh key={g} position={[LAMP_X(i), 1.12, -0.35]}>
            <cylinderGeometry args={[0.13, 0.15, 0.36, 10]} />
            <meshStandardMaterial color={color} emissive={lit ? color : "#000000"} emissiveIntensity={lit ? 0.9 : 0} flatShading />
          </mesh>
        );
      })}
    </group>
  );
}

/** The head chef's board: one block per planned portion. */
function Board({ count, active, palette }: { count: number; active: boolean; palette: Palette }) {
  const n = Math.min(8, count);
  return (
    <group position={[0, 1.15, -0.45]}>
      {Array.from({ length: n }, (_, i) => (
        <mesh key={i} position={[-0.6 + (i % 4) * 0.4, 0.05 + Math.floor(i / 4) * 0.3, 0]} scale={active ? 1 : 0.8}>
          <boxGeometry args={[0.28, 0.2, 0.08]} />
          <meshStandardMaterial color={active ? palette.accent : palette.line} flatShading />
        </mesh>
      ))}
    </group>
  );
}

function Gauge({ bps, palette }: { bps: number | null; palette: Palette }) {
  const ref = useRef<THREE.Mesh>(null);
  const target = bps === null ? 0 : -Math.max(-1, Math.min(1, bps / 100)) * (Math.PI / 2.4);
  useFrame(() => {
    if (ref.current) ref.current.rotation.z += (target - ref.current.rotation.z) * 0.12;
  });
  return (
    <group position={[0, 1.3, -0.3]}>
      <mesh>
        <torusGeometry args={[0.42, 0.04, 6, 24, Math.PI]} />
        <meshStandardMaterial color={palette.muted} flatShading />
      </mesh>
      <mesh ref={ref}>
        <boxGeometry args={[0.04, 0.42, 0.04]} />
        <meshStandardMaterial color={bps === null ? palette.muted : bps >= -50 ? palette.good : palette.warn} flatShading />
      </mesh>
    </group>
  );
}

function Scene({ steps, index, progress, onPick, palette }: { steps: KitchenStep[]; index: number; progress: RefObject<number>; onPick: (s: KitchenStation) => void; palette: Palette }) {
  const step = steps[index];
  const prev = steps[index - 1];
  const portions = useMemo(() => {
    const plan = [...steps.slice(0, index + 1)].reverse().find((s) => s.station === "chef" && s.eventType === "plan_created");
    const m = plan?.lines.find((l) => /portion/.test(l))?.match(/^(\d+) portion/);
    return m ? Number(m[1]) : 0;
  }, [steps, index]);
  const bps = step?.station === "quality" ? Number(step.title.match(/([+-]?\d+(?:\.\d+)?) bps/)?.[1] ?? NaN) : NaN;
  const heat = step?.station === "grill" ? 1 : 0;
  return (
    <>
      <color attach="background" args={[palette.bg]} />
      <ambientLight intensity={1.15} />
      <directionalLight position={[3, 8, 6]} intensity={1.6} />
      <mesh rotation={[-Math.PI / 2, 0, 0]} position={[0, 0, 0]}>
        <planeGeometry args={[22, 6]} />
        <meshStandardMaterial color={mix(palette.bg, palette.text, 0.05)} roughness={1} />
      </mesh>
      <Station id="counter" active={step?.station === "counter"} palette={palette} onPick={onPick}>
        <mesh position={[0, 1.0 + (step?.station === "counter" ? 0.18 : 0), -0.3]}>
          <boxGeometry args={[0.5, step?.station === "counter" ? 0.5 : 0.12, 0.03]} />
          <meshStandardMaterial color={palette.text} flatShading />
        </mesh>
      </Station>
      <Station id="pass" active={step?.station === "pass"} palette={palette} onPick={onPick}>
        <mesh position={[0, 1.45, -0.55]}>
          <boxGeometry args={[1.4, 0.05, 0.05]} />
          <meshStandardMaterial color={palette.muted} flatShading />
        </mesh>
        <mesh position={[0, 1.22, -0.53]}>
          <boxGeometry args={[0.36, 0.42, 0.02]} />
          <meshStandardMaterial color={step?.station === "pass" ? palette.text : palette.line} flatShading />
        </mesh>
      </Station>
      <Station id="chef" active={step?.station === "chef"} palette={palette} onPick={onPick}>
        <Board count={portions} active={step?.station === "chef"} palette={palette} />
      </Station>
      <Station id="guards" active={step?.station === "guards"} palette={palette} onPick={onPick}>
        <Lamps step={step} palette={palette} />
      </Station>
      <Station id="grill" active={step?.station === "grill"} palette={palette} onPick={onPick}>
        <mesh position={[0, 0.94, 0]}>
          <boxGeometry args={[1.3, 0.06, 1.1]} />
          <meshStandardMaterial color={palette.line} emissive={palette.warn} emissiveIntensity={heat * 0.55} flatShading />
        </mesh>
      </Station>
      <Station id="quality" active={step?.station === "quality"} palette={palette} onPick={onPick}>
        <Gauge bps={Number.isFinite(bps) ? bps : null} palette={palette} />
      </Station>
      <Station id="bag" active={step?.station === "bag"} palette={palette} onPick={onPick}>
        <mesh position={[step?.station === "bag" ? 0.25 : 0, 1.2, 0]}>
          <boxGeometry args={[0.55, 0.6, 0.4]} />
          <meshStandardMaterial color={step?.station === "bag" ? palette.good : palette.line} flatShading />
        </mesh>
      </Station>
      <Portion step={step} prev={prev} progress={progress} palette={palette} />
    </>
  );
}

/** Projects each station to the canvas and reports its horizontal position in percent, for the labels. */
function LabelProbe({ onPositions }: { onPositions: (p: Record<KitchenStation, number>) => void }) {
  const { camera, size } = useThree();
  useEffect(() => {
    const out = {} as Record<KitchenStation, number>;
    for (const st of KITCHEN_STATIONS) {
      const v = new THREE.Vector3(X[st.id], 0, 0.8).project(camera);
      out[st.id] = Math.max(4, Math.min(96, ((v.x + 1) / 2) * 100));
    }
    onPositions(out);
  }, [camera, size.width, size.height, onPositions]);
  return null;
}

/**
 * The 3D kitchen. Renders only while visible and playing; otherwise it draws on demand, so a paused
 * or off-screen scene costs no frames. Device pixel ratio is capped at 2.
 */
export default function KitchenScene({ steps, index, progress, playing, visible, onPick, height = 300 }: { steps: KitchenStep[]; index: number; progress: RefObject<number>; playing: boolean; visible: boolean; onPick: (s: KitchenStation) => void; height?: number }) {
  const palette = usePalette();
  const [pos, setPos] = useState<Record<KitchenStation, number> | null>(null);
  const current = steps[index]?.station;
  return (
    <div style={{ height }} className="relative w-full overflow-hidden rounded-xl border border-line">
      <Canvas
        dpr={[1, 2]}
        frameloop={playing && visible ? "always" : "demand"}
        camera={{ position: [0.4, 4.6, 7.4], fov: 40, near: 0.1, far: 60 }}
        gl={{ antialias: true, powerPreference: "low-power" }}
        onCreated={({ camera }) => camera.lookAt(0.4, 0.4, 0)}
        aria-label="Exit kitchen: the run's events played as a restaurant order"
        role="img"
      >
        <Scene steps={steps} index={index} progress={progress} onPick={onPick} palette={palette} />
        <LabelProbe onPositions={setPos} />
      </Canvas>
      {pos ? (
        <div className="pointer-events-none absolute inset-x-0 bottom-1.5 h-8">
          {KITCHEN_STATIONS.map((st) => (
            <button
              key={st.id}
              type="button"
              onClick={() => onPick(st.id)}
              aria-current={current === st.id ? "step" : undefined}
              style={{ left: `${pos[st.id]}%` }}
              className={`pointer-events-auto absolute -translate-x-1/2 min-h-6 whitespace-nowrap rounded-md px-2 py-1 text-[0.7rem] font-semibold ${current === st.id ? "bg-panel-2 text-text" : "hidden text-muted hover:text-text sm:block"}`}
            >
              {st.name}
            </button>
          ))}
        </div>
      ) : null}
    </div>
  );
}
