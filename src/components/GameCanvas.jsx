import { memo, useEffect, useRef } from 'react';
import Phaser from 'phaser';
import { ArenaScene } from '../scenes/ArenaScene.js';

const GameCanvas = memo(function GameCanvas({
  mode,
  mapId,
  localSimRef,
  boostRef,
  colorThemeRef,
  accountLevelRef,
  customFaceEnabled = true,
  reducedParticles,
  orientationPref,
  isDemo = false,
  onHudUpdate,
  onPlayerKilled,
  onKillFeed,
  onKillConfirm,
  onBanner,
  onTogglePause,
  onSceneReady,
}) {
  const containerRef = useRef(null);
  const gameRef = useRef(null);
  const sceneRef = useRef(null);
  const mapIdRef = useRef(mapId);
  mapIdRef.current = mapId;
  const customFaceEnabledRef = useRef(customFaceEnabled);
  customFaceEnabledRef.current = customFaceEnabled;

  const callbacksRef = useRef({
    onHudUpdate,
    onPlayerKilled,
    onKillFeed,
    onKillConfirm,
    onBanner,
    onTogglePause,
    onSceneReady,
  });

  callbacksRef.current = {
    onHudUpdate,
    onPlayerKilled,
    onKillFeed,
    onKillConfirm,
    onBanner,
    onTogglePause,
    onSceneReady,
  };

  useEffect(() => {
    if (!containerRef.current) return;

    const getDpr = () => {
      if (typeof window === 'undefined') return 1;
      return Math.min(2.5, Math.max(1, window.devicePixelRatio || 1));
    };

    const bridge = {
      getMapId: () => mapIdRef.current,
      getMode: () => mode,
      getDpr,
      isDemo: () => Boolean(isDemo),
      isCustomFaceEnabled: () => Boolean(customFaceEnabledRef.current),
      getLocalSim: () => localSimRef.current,
      getBoost: () => Boolean(boostRef?.current),
      getColorTheme: () => colorThemeRef?.current || '',
      getAccountLevel: () => Math.max(1, Math.floor(Number(accountLevelRef?.current || 1))),
      isReducedParticles: () => reducedParticles,
      attachScene: (scene) => {
        sceneRef.current = scene;
        scene?.setMap?.(mapIdRef.current);
        callbacksRef.current.onSceneReady?.(scene);
      },
      onHudUpdate: (hud) => callbacksRef.current.onHudUpdate?.(hud),
      onKillFeed: (item) => callbacksRef.current.onKillFeed?.(item),
      onKillConfirm: (item) => callbacksRef.current.onKillConfirm?.(item),
      onBanner: (text) => callbacksRef.current.onBanner?.(text),
      onTogglePause: () => callbacksRef.current.onTogglePause?.(),
    };

    const initDpr = getDpr();
    const initCssW = Math.max(1, containerRef.current.clientWidth || window.innerWidth);
    const initCssH = Math.max(1, containerRef.current.clientHeight || window.innerHeight);

    const config = {
      type: Phaser.AUTO,
      parent: containerRef.current,
      width: Math.round(initCssW * initDpr),
      height: Math.round(initCssH * initDpr),
      backgroundColor: '#0B0F17',
      scale: {
        mode: Phaser.Scale.NONE,
        zoom: 1 / initDpr,
        autoCenter: Phaser.Scale.NO_CENTER,
      },
      fps: {
        target: 60,
        smoothStep: true,
      },
      render: {
        antialias: true,
        pixelArt: false,
        roundPixels: false,
        powerPreference: 'high-performance',
        batchSize: 4096,
      },
      scene: [],
    };

    const game = new Phaser.Game(config);
    gameRef.current = game;
    game.registry.set('bridge', bridge);
    game.scene.add('ArenaScene', ArenaScene, true, { bridge });

    const syncCanvasSize = () => {
      const el = containerRef.current;
      if (!el || !gameRef.current?.scale) return;
      const dpr = getDpr();
      const cssW = Math.max(1, el.clientWidth || window.innerWidth);
      const cssH = Math.max(1, el.clientHeight || window.innerHeight);
      const pixelW = Math.max(1, Math.round(cssW * dpr));
      const pixelH = Math.max(1, Math.round(cssH * dpr));
      try {
        gameRef.current.scale.setZoom(1 / dpr);
        gameRef.current.scale.resize(pixelW, pixelH);
        const canvas = gameRef.current.canvas;
        if (canvas) {
          canvas.style.width = `${cssW}px`;
          canvas.style.height = `${cssH}px`;
        }
      } catch {}
    };

    syncCanvasSize();

    let ro = null;
    if (typeof ResizeObserver !== 'undefined' && containerRef.current) {
      ro = new ResizeObserver(syncCanvasSize);
      ro.observe(containerRef.current);
    }
    window.addEventListener('resize', syncCanvasSize);
    window.addEventListener('orientationchange', syncCanvasSize);

    return () => {
      if (ro) ro.disconnect();
      window.removeEventListener('resize', syncCanvasSize);
      window.removeEventListener('orientationchange', syncCanvasSize);
      sceneRef.current = null;
      try {
        game.destroy(true);
      } catch {}
      gameRef.current = null;
    };
  }, [mode, isDemo, localSimRef, reducedParticles]);

  useEffect(() => {
    sceneRef.current?.setMap?.(mapId);
  }, [mapId]);

  const aspectClass =
    orientationPref === 'portrait'
      ? 'max-w-[460px] mx-auto border-x border-slate-800/80'
      : 'w-full';

  return (
    <div
      onContextMenu={(e) => e.preventDefault()}
      className={`relative z-0 isolate h-full ${aspectClass} bg-[#0B0F17] overflow-hidden select-none`}
    >
      <div ref={containerRef} className="w-full h-full touch-none" />
    </div>
  );
});

export default GameCanvas;
