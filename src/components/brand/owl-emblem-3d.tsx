"use client";

import Image from "next/image";
import { useEffect, useRef, useState } from "react";

const MODEL_URL = "/brand/black-owl-emblem.glb";
const DECODER_PATH = "/brand/draco/";
const STILL_URL = "/brand/black-owl-emblem.png";

/**
 * The Black Owl emblem in 3D. A pre-rendered still shows first and stays when
 * motion is reduced, WebGL is unavailable, or the model fails to load.
 */
export function OwlEmblem3D({ className = "" }: { className?: string }) {
  const hostRef = useRef<HTMLDivElement>(null);
  const [live, setLive] = useState(false);

  useEffect(() => {
    const host = hostRef.current;
    if (!host) return;
    if (window.matchMedia("(prefers-reduced-motion: reduce)").matches) return;

    let disposed = false;
    let cleanup: (() => void) | null = null;

    void (async () => {
      const THREE = await import("three");
      const [{ GLTFLoader }, { DRACOLoader }, { RoomEnvironment }] = await Promise.all([
        import("three/addons/loaders/GLTFLoader.js"),
        import("three/addons/loaders/DRACOLoader.js"),
        import("three/addons/environments/RoomEnvironment.js"),
      ]);
      if (disposed) return;

      let renderer: InstanceType<typeof THREE.WebGLRenderer>;
      try {
        renderer = new THREE.WebGLRenderer({ alpha: true, antialias: true, powerPreference: "low-power" });
      } catch {
        return; // No WebGL: the still stays.
      }
      renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
      renderer.outputColorSpace = THREE.SRGBColorSpace;
      renderer.toneMapping = THREE.ACESFilmicToneMapping;
      renderer.toneMappingExposure = 1.05;
      const canvas = renderer.domElement;
      canvas.setAttribute("aria-hidden", "true");
      canvas.className = "absolute inset-0 size-full";
      canvas.style.opacity = "0";
      canvas.style.transition = "opacity 700ms ease";

      const scene = new THREE.Scene();
      const pmrem = new THREE.PMREMGenerator(renderer);
      const environment = pmrem.fromScene(new RoomEnvironment(), 0.04).texture;
      scene.environment = environment;

      const key = new THREE.DirectionalLight(0xfff1dc, 2.2);
      key.position.set(-3, 4, 5);
      const rim = new THREE.DirectionalLight(0xff9a5c, 1.4);
      rim.position.set(4, -1, -2);
      scene.add(key, rim);

      const camera = new THREE.PerspectiveCamera(24, 1, 0.1, 50);
      camera.position.set(0, 0, 5.4);

      const gold = new THREE.MeshStandardMaterial({
        color: new THREE.Color().setRGB(0.69, 0.52, 0.24, THREE.LinearSRGBColorSpace),
        metalness: 1,
        roughness: 0.3,
      });

      const draco = new DRACOLoader().setDecoderPath(DECODER_PATH).setDecoderConfig({ type: "wasm" });
      const loader = new GLTFLoader().setDRACOLoader(draco);

      let emblem: InstanceType<typeof THREE.Group>;
      try {
        const gltf = await loader.loadAsync(MODEL_URL);
        emblem = gltf.scene;
      } catch {
        draco.dispose();
        pmrem.dispose();
        environment.dispose();
        gold.dispose();
        renderer.dispose();
        return; // Model unavailable: the still stays.
      }
      draco.dispose();
      if (disposed) {
        renderer.dispose();
        return;
      }

      const geometries: { dispose: () => void }[] = [];
      let ring: InstanceType<typeof THREE.Object3D> | null = null;
      emblem.traverse((node) => {
        if (node instanceof THREE.Mesh) {
          node.material = gold;
          geometries.push(node.geometry);
        }
        if (node.name === "ring") ring = node;
      });
      scene.add(emblem);
      host.appendChild(canvas);

      const resize = () => {
        const { width, height } = host.getBoundingClientRect();
        if (width === 0 || height === 0) return;
        renderer.setSize(width, height, false);
        camera.aspect = width / height;
        camera.updateProjectionMatrix();
      };
      resize();
      const resizeObserver = new ResizeObserver(resize);
      resizeObserver.observe(host);

      const pointer = { x: 0, y: 0 };
      const tilt = { x: 0, y: 0 };
      const onPointerMove = (event: PointerEvent) => {
        pointer.x = (event.clientX / window.innerWidth) * 2 - 1;
        pointer.y = (event.clientY / window.innerHeight) * 2 - 1;
      };
      window.addEventListener("pointermove", onPointerMove, { passive: true });

      let visible = true;
      const visibility = new IntersectionObserver(([entry]) => {
        visible = entry.isIntersecting;
      });
      visibility.observe(host);

      const clock = new THREE.Clock();
      let frame = 0;
      const render = () => {
        frame = requestAnimationFrame(render);
        if (!visible || document.hidden) {
          clock.getDelta();
          return;
        }
        const t = clock.getElapsedTime();
        tilt.x += (pointer.y * 0.18 - tilt.x) * 0.05;
        tilt.y += (pointer.x * 0.35 - tilt.y) * 0.05;
        emblem.rotation.y = Math.sin(t * 0.35) * 0.32 + tilt.y;
        emblem.rotation.x = tilt.x;
        emblem.position.y = Math.sin(t * 0.8) * 0.03;
        if (ring) (ring as InstanceType<typeof THREE.Object3D>).rotation.z = Math.sin(t * 0.25) * 0.06;
        renderer.render(scene, camera);
      };
      render();
      requestAnimationFrame(() => {
        canvas.style.opacity = "1";
      });
      setLive(true);

      cleanup = () => {
        cancelAnimationFrame(frame);
        window.removeEventListener("pointermove", onPointerMove);
        resizeObserver.disconnect();
        visibility.disconnect();
        for (const geometry of geometries) geometry.dispose();
        gold.dispose();
        environment.dispose();
        pmrem.dispose();
        renderer.dispose();
        canvas.remove();
      };
    })();

    return () => {
      disposed = true;
      cleanup?.();
    };
  }, []);

  return (
    <div
      ref={hostRef}
      role="img"
      aria-label="Black Owl emblem"
      className={`relative aspect-square ${className}`}
    >
      <Image
        alt=""
        aria-hidden="true"
        className={`object-contain transition-opacity duration-700 motion-reduce:transition-none ${live ? "opacity-0" : "opacity-100"}`}
        fill
        priority
        sizes="(min-width: 1024px) 30vw, 70vw"
        src={STILL_URL}
      />
    </div>
  );
}
