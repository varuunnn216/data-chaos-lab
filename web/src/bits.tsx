import { useEffect, useRef } from "react";

/**
 * React Bits "Squares"-inspired subtle animated grid background tailored to
 * Data Chaos Lab's dark-slate & lime palette (#0c1010 / #cbf480).
 * Respects prefers-reduced-motion and uses zero external dependencies.
 */
export function ChaosGridBackground() {
  const canvasRef = useRef<HTMLCanvasElement>(null);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext("2d");
    if (!ctx) return;

    const reduced = window.matchMedia?.("(prefers-reduced-motion: reduce)").matches ?? false;
    const cellSize = 46;
    let raf = 0;
    let width = 0;
    let height = 0;
    let offsetX = 0;
    let offsetY = 0;
    const pointer = { x: -9999, y: -9999 };

    // Deterministic subtle glowing cells so the grid feels like a living data matrix
    const highlights = [
      { gx: 3, gy: 2, color: "rgba(203, 244, 128, 0.085)" },
      { gx: 9, gy: 4, color: "rgba(226, 206, 255, 0.075)" },
      { gx: 14, gy: 3, color: "rgba(255, 207, 132, 0.065)" },
      { gx: 6, gy: 9, color: "rgba(203, 244, 128, 0.07)" },
      { gx: 17, gy: 8, color: "rgba(198, 245, 170, 0.07)" },
      { gx: 11, gy: 12, color: "rgba(226, 206, 255, 0.06)" },
    ];

    function resize() {
      const dpr = Math.min(window.devicePixelRatio || 1, 2);
      width = window.innerWidth;
      height = window.innerHeight;
      canvas!.width = Math.floor(width * dpr);
      canvas!.height = Math.floor(height * dpr);
      ctx!.setTransform(dpr, 0, 0, dpr, 0, 0);
    }

    function draw(time: number) {
      ctx!.clearRect(0, 0, width, height);
      const startX = -cellSize + (offsetX % cellSize);
      const startY = -cellSize + (offsetY % cellSize);

      ctx!.lineWidth = 1;
      ctx!.strokeStyle = "rgba(42, 53, 48, 0.42)";

      const cols = Math.ceil(width / cellSize) + 2;
      const rows = Math.ceil(height / cellSize) + 2;

      for (let col = 0; col < cols; col++) {
        const x = startX + col * cellSize;
        for (let row = 0; row < rows; row++) {
          const y = startY + row * cellSize;
          const cx = x + cellSize * 0.5;
          const cy = y + cellSize * 0.5;
          const dist = Math.hypot(cx - pointer.x, cy - pointer.y);

          if (dist < 150) {
            const alpha = (1 - dist / 150) * 0.14;
            ctx!.fillStyle = `rgba(203, 244, 128, ${alpha.toFixed(3)})`;
            ctx!.fillRect(x + 1, y + 1, cellSize - 2, cellSize - 2);
          } else {
            for (const h of highlights) {
              if (col % 20 === h.gx && row % 14 === h.gy) {
                const wave = reduced ? 1 : 0.65 + 0.35 * Math.sin(time * 0.0012 + h.gx);
                ctx!.globalAlpha = wave;
                ctx!.fillStyle = h.color;
                ctx!.fillRect(x + 1, y + 1, cellSize - 2, cellSize - 2);
                ctx!.globalAlpha = 1;
              }
            }
          }
          ctx!.strokeRect(x + 0.5, y + 0.5, cellSize, cellSize);
        }
      }

      // Soft radial vignette so center content stays crisp and readable
      const grad = ctx!.createRadialGradient(
        width * 0.5,
        height * 0.35,
        Math.min(width, height) * 0.12,
        width * 0.5,
        height * 0.5,
        Math.max(width, height) * 0.78,
      );
      grad.addColorStop(0, "rgba(12, 16, 16, 0.12)");
      grad.addColorStop(1, "rgba(12, 16, 16, 0.92)");
      ctx!.fillStyle = grad;
      ctx!.fillRect(0, 0, width, height);

      if (!reduced) {
        offsetX = (offsetX + 0.16) % cellSize;
        offsetY = (offsetY + 0.1) % cellSize;
        raf = requestAnimationFrame(draw);
      }
    }

    const onMove = (ev: MouseEvent) => {
      pointer.x = ev.clientX;
      pointer.y = ev.clientY;
    };
    const onLeave = () => {
      pointer.x = -9999;
      pointer.y = -9999;
    };

    resize();
    raf = requestAnimationFrame(draw);
    window.addEventListener("resize", resize);
    window.addEventListener("mousemove", onMove, { passive: true });
    window.addEventListener("mouseleave", onLeave);
    return () => {
      cancelAnimationFrame(raf);
      window.removeEventListener("resize", resize);
      window.removeEventListener("mousemove", onMove);
      window.removeEventListener("mouseleave", onLeave);
    };
  }, []);

  return <canvas ref={canvasRef} className="bg-grid" aria-hidden="true" />;
}
