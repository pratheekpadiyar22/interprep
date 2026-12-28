(function (global) {
  const ENTRANCE_MS = 7600;
  const ALLEY_START_Z = 25.8;
  const DOOR_STOP_Z = 7.4;
  const reduceMotionQuery = window.matchMedia("(prefers-reduced-motion: reduce)");

  function prefersReducedMotion() {
    return Boolean(reduceMotionQuery && reduceMotionQuery.matches);
  }

  function easeInOutCubic(t) {
    return t < 0.5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2;
  }

  function clamp01(v) {
    return Math.min(1, Math.max(0, v));
  }

  function lerp(a, b, t) {
    return a + (b - a) * t;
  }

  let renderer, scene, camera, threeReady = false;
  let leftDoorPivot, rightDoorPivot, lockIndicator, dustPoints;
  let mouseOffset = { x: 0, y: 0 };
  let activeSpeakerKey = null;
  let panelReaction = { key: null, type: "idle", startedAt: 0 };
  let entranceAnim = { running: false, startedAt: 0, onComplete: null };
  let doorUnlockedState = false;

  const personaRigs = {};
  const spotLights = {};
  const PERSONA_POS_X = { hr: -1.85, banker: 0, audit: 1.85 };
  const PERSONA_POS_Z = { hr: -1.28, banker: -1.34, audit: -1.28 };
  const PERSONA_ACCENTS = { hr: 0xb2f5ea, banker: 0xc7d2fe, audit: 0xfde68a };
  const cameraTargetPos = { x: 0, y: 2.32, z: ALLEY_START_Z };
  const cameraLookTarget = { x: 0, y: 1.95, z: 6.2 };
  const currentLook = { x: 0, y: 1.95, z: 6.2 };

  /* ================= PROCEDURAL LIGHT TEXTURES ================= */
  function createOakTexture(THREE) {
    const c = document.createElement("canvas");
    c.width = 512;
    c.height = 512;
    const ctx = c.getContext("2d");
    ctx.fillStyle = "#c9a67c";
    ctx.fillRect(0, 0, 512, 512);
    for (let i = 0; i < 110; i++) {
      const y = (i / 110) * 512;
      ctx.fillStyle = i % 3 === 0 ? "rgba(148, 108, 66, 0.16)" : "rgba(232, 206, 170, 0.22)";
      ctx.fillRect(0, y, 512, 2 + (i % 4));
    }
    const tex = new THREE.CanvasTexture(c);
    tex.wrapS = THREE.RepeatWrapping;
    tex.wrapT = THREE.RepeatWrapping;
    tex.repeat.set(2, 1);
    return tex;
  }

  function createPaverTexture(THREE) {
    const c = document.createElement("canvas");
    c.width = 512;
    c.height = 512;
    const ctx = c.getContext("2d");
    ctx.fillStyle = "#e8edf3";
    ctx.fillRect(0, 0, 512, 512);
    // Subtle travertine tile variation
    for (let y = 0; y < 512; y += 64) {
      for (let x = 0; x < 512; x += 128) {
        const shade = ((x * 3 + y * 5) % 13) - 6;
        const base = 234 + shade;
        ctx.fillStyle = `rgb(${base}, ${base + 3}, ${base + 8})`;
        ctx.fillRect(x + 2, y + 2, 124, 60);
      }
    }
    ctx.strokeStyle = "rgba(145, 160, 180, 0.26)";
    ctx.lineWidth = 2;
    for (let y = 0; y <= 512; y += 64) {
      ctx.beginPath(); ctx.moveTo(0, y); ctx.lineTo(512, y); ctx.stroke();
    }
    for (let x = 0; x <= 512; x += 128) {
      ctx.beginPath(); ctx.moveTo(x, 0); ctx.lineTo(x, 512); ctx.stroke();
    }
    const tex = new THREE.CanvasTexture(c);
    tex.wrapS = THREE.RepeatWrapping;
    tex.wrapT = THREE.RepeatWrapping;
    tex.repeat.set(4, 14);
    return tex;
  }

  function createDayGlassFacadeTexture(THREE) {
    const c = document.createElement("canvas");
    c.width = 256;
    c.height = 512;
    const ctx = c.getContext("2d");
    const bg = ctx.createLinearGradient(0, 0, 256, 512);
    bg.addColorStop(0.0, "#b8d2ec");
    bg.addColorStop(0.45, "#d4e4f4");
    bg.addColorStop(0.85, "#e6eef6");
    bg.addColorStop(1.0, "#c8d9eb");
    ctx.fillStyle = bg;
    ctx.fillRect(0, 0, 256, 512);

    // Subtle sunlit glass reflection diagonal band
    ctx.fillStyle = "rgba(255, 255, 255, 0.28)";
    ctx.beginPath();
    ctx.moveTo(40, 0); ctx.lineTo(135, 0); ctx.lineTo(256, 310); ctx.lineTo(256, 420); ctx.lineTo(40, 0);
    ctx.fill();

    // Window pane mullions & spandrels
    for (let y = 0; y < 512; y += 44) {
      ctx.fillStyle = "rgba(242, 245, 250, 0.72)";
      ctx.fillRect(0, y, 256, 10);
      for (let x = 0; x < 256; x += 32) {
        if (((x * 7 + y * 11) % 9) > 6) {
          ctx.fillStyle = "rgba(255, 248, 232, 0.28)";
          ctx.fillRect(x + 2, y + 10, 28, 32);
        }
        ctx.fillStyle = "rgba(182, 198, 218, 0.55)";
        ctx.fillRect(x, y, 2, 44);
      }
    }
    const tex = new THREE.CanvasTexture(c);
    tex.wrapS = THREE.RepeatWrapping;
    tex.wrapT = THREE.RepeatWrapping;
    return tex;
  }

  function createDaySkyTexture(THREE) {
    const c = document.createElement("canvas");
    c.width = 64;
    c.height = 512;
    const ctx = c.getContext("2d");
    const g = ctx.createLinearGradient(0, 0, 0, 512);
    g.addColorStop(0.0, "#7eb0e4");
    g.addColorStop(0.32, "#a9ccf0");
    g.addColorStop(0.62, "#d8e8f8");
    g.addColorStop(0.84, "#f4f1e8");
    g.addColorStop(1.0, "#e5ecf5");
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, 64, 512);
    return new THREE.CanvasTexture(c);
  }

  function createSignTexture(THREE, title, subtitle, lightBg = true) {
    const c = document.createElement("canvas");
    c.width = 512;
    c.height = 192;
    const ctx = c.getContext("2d");
    ctx.fillStyle = lightBg ? "rgba(255,255,255,0.92)" : "#16243d";
    ctx.fillRect(0, 0, 512, 192);
    ctx.strokeStyle = "#b88428";
    ctx.lineWidth = 6;
    ctx.strokeRect(10, 10, 492, 172);
    ctx.fillStyle = lightBg ? "#8c5e14" : "#e9c478";
    ctx.font = "700 34px Inter, sans-serif";
    ctx.textAlign = "center";
    ctx.fillText(title, 256, 86);
    ctx.fillStyle = lightBg ? "#334460" : "#cbd5e8";
    ctx.font = "600 22px Inter, sans-serif";
    ctx.fillText(subtitle, 256, 134);
    return new THREE.CanvasTexture(c);
  }

  function addPart(parent, geo, mat, pos = [0, 0, 0], rot = [0, 0, 0], cast = true, receive = true) {
    const m = new window.THREE.Mesh(geo, mat);
    m.position.set(pos[0], pos[1], pos[2]);
    if (rot[0] || rot[1] || rot[2]) m.rotation.set(rot[0], rot[1], rot[2]);
    m.castShadow = cast;
    m.receiveShadow = receive;
    parent.add(m);
    return m;
  }

  function addPottedPlant(THREE, parent, x, z, scale = 1, mats) {
    const g = new THREE.Group();
    g.position.set(x, 0, z);
    g.scale.setScalar(scale);
    addPart(g, new THREE.CylinderGeometry(0.32, 0.24, 0.56, 16), mats.ceramic, [0, 0.28, 0], [0, 0, 0], true, true);
    addPart(g, new THREE.TorusGeometry(0.32, 0.018, 8, 22), mats.brass, [0, 0.55, 0], [Math.PI / 2, 0, 0], false, false);
    addPart(g, new THREE.CylinderGeometry(0.28, 0.28, 0.05, 14), mats.soil, [0, 0.53, 0], [0, 0, 0], false, true);
    addPart(g, new THREE.CylinderGeometry(0.035, 0.05, 0.85, 8), mats.trunk, [0, 0.94, 0], [0, 0, 0], true, false);
    addPart(g, new THREE.SphereGeometry(0.42, 14, 12), mats.leafLight, [0, 1.46, 0], [0, 0, 0], true, true);
    addPart(g, new THREE.SphereGeometry(0.30, 12, 10), mats.leafDark, [-0.22, 1.28, 0.14], [0, 0, 0], true, true);
    addPart(g, new THREE.SphereGeometry(0.28, 12, 10), mats.leafMid, [0.22, 1.32, -0.10], [0, 0, 0], true, true);
    parent.add(g);
  }

  function buildCorporateAlley(THREE, mats) {
    const alley = new THREE.Group();

    // Extended Travertine Promenade Floor (from door z=4.2 out to z=34)
    addPart(alley, new THREE.PlaneGeometry(18, 32), mats.paver, [0, 0.004, 20.2], [-Math.PI / 2, 0, 0], false, true);

    // Subtle brighter center carpet-stone runner leading straight to the executive door
    addPart(alley, new THREE.BoxGeometry(2.8, 0.012, 27.5), mats.marbleLight, [0, 0.008, 18.0], [0, 0, 0], false, true);

    // Twin brushed-brass guide rails inlaid into the walkway
    [-1.42, 1.42].forEach(bx => {
      addPart(alley, new THREE.BoxGeometry(0.075, 0.016, 27.5), mats.brass, [bx, 0.01, 18.0], [0, 0, 0], false, true);
    });

    // Subtle inlaid directional brass chevron strips down the promenade
    [22.5, 18.5, 14.5, 10.5, 6.8].forEach(cz => {
      addPart(alley, new THREE.BoxGeometry(0.68, 0.015, 0.055), mats.brass, [-0.28, 0.012, cz], [0, 0.52, 0], false, false);
      addPart(alley, new THREE.BoxGeometry(0.68, 0.015, 0.055), mats.brass, [0.28, 0.012, cz], [0, -0.52, 0], false, false);
    });

    // Flanking Daylight Glass Corporate Towers & Colonnade
    const dayFacadeMat = new THREE.MeshStandardMaterial({
      color: 0xffffff,
      map: createDayGlassFacadeTexture(THREE),
      roughness: 0.18,
      metalness: 0.35
    });

    [-1, 1].forEach(side => {
      const facadeX = side * 6.4;
      // Continuous glass tower curtain wall flanking the alley
      addPart(alley, new THREE.BoxGeometry(1.6, 22, 26.5), dayFacadeMat, [facadeX, 11, 17.5], [0, 0, 0], true, true);
      // Warm limestone plinth / base podium along walkway edge
      addPart(alley, new THREE.BoxGeometry(2.0, 1.15, 26.8), mats.limestone, [side * 6.2, 0.575, 17.5], [0, 0, 0], true, true);
      // Projecting glass-and-brass pedestrian canopy along lower tower edge
      addPart(alley, new THREE.BoxGeometry(1.7, 0.12, 25.0), mats.glassClear, [side * 4.9, 4.15, 17.5], [0, 0, 0], true, false);
      addPart(alley, new THREE.BoxGeometry(0.10, 0.15, 25.0), mats.brass, [side * 4.05, 4.15, 17.5], [0, 0, 0], false, false);

      // Rhythmic architectural limestone & champagne-brass vertical fins
      [6.8, 10.6, 14.4, 18.2, 22.0, 25.8, 29.4].forEach(fz => {
        addPart(alley, new THREE.BoxGeometry(0.55, 18.5, 0.42), mats.limestone, [side * 5.45, 9.25, fz], [0, 0, 0], true, true);
        addPart(alley, new THREE.BoxGeometry(0.08, 18.5, 0.10), mats.brass, [side * 5.16, 9.25, fz], [0, 0, 0], false, false);
      });

      // Raised planter beds with lush sculptural trees along the alley
      [8.4, 13.4, 18.4, 23.4, 28.0].forEach((pz, i) => {
        addPart(alley, new THREE.BoxGeometry(1.4, 0.52, 2.2), mats.limestone, [side * 3.85, 0.26, pz], [0, 0, 0], true, true);
        addPart(alley, new THREE.BoxGeometry(1.46, 0.05, 2.26), mats.brass, [side * 3.85, 0.52, pz], [0, 0, 0], false, false);
        addPart(alley, new THREE.BoxGeometry(1.18, 0.08, 1.98), mats.soil, [side * 3.85, 0.51, pz], [0, 0, 0], false, true);
        // Sculptural tree inside each planter
        const tx = side * 3.85;
        addPart(alley, new THREE.CylinderGeometry(0.05, 0.075, 1.55, 8), mats.trunk, [tx, 1.28, pz], [0, 0, 0], true, false);
        const hBoost = (i % 2) * 0.25;
        addPart(alley, new THREE.SphereGeometry(0.72, 14, 12), mats.leafLight, [tx, 2.38 + hBoost, pz], [0, 0, 0], true, true);
        addPart(alley, new THREE.SphereGeometry(0.50, 12, 10), mats.leafMid, [tx - side * 0.28, 2.15 + hBoost, pz + 0.34], [0, 0, 0], true, true);
        addPart(alley, new THREE.SphereGeometry(0.48, 12, 10), mats.leafDark, [tx + side * 0.2, 2.20 + hBoost, pz - 0.36], [0, 0, 0], true, true);
      });

      // Sleek architectural path bollards with warm glowing caps
      [6.4, 11.4, 16.4, 21.4, 26.2].forEach(lz => {
        addPart(alley, new THREE.CylinderGeometry(0.07, 0.085, 0.86, 12), mats.champagneMetal, [side * 2.52, 0.43, lz], [0, 0, 0], true, true);
        addPart(alley, new THREE.CylinderGeometry(0.068, 0.068, 0.14, 12), mats.warmGlow, [side * 2.52, 0.78, lz], [0, 0, 0], false, false);
        addPart(alley, new THREE.CylinderGeometry(0.08, 0.08, 0.04, 12), mats.brass, [side * 2.52, 0.87, lz], [0, 0, 0], false, false);
      });

      // Minimalist light-oak plaza benches tucked between planters
      [10.9, 20.9].forEach(bz => {
        addPart(alley, new THREE.BoxGeometry(0.75, 0.08, 2.0), mats.wood, [side * 3.72, 0.48, bz], [0, 0, 0], true, true);
        addPart(alley, new THREE.BoxGeometry(0.60, 0.44, 0.12), mats.champagneMetal, [side * 3.72, 0.22, bz - 0.72], [0, 0, 0], true, true);
        addPart(alley, new THREE.BoxGeometry(0.60, 0.44, 0.12), mats.champagneMetal, [side * 3.72, 0.22, bz + 0.72], [0, 0, 0], true, true);
      });
    });

    // Overhead Glass & Brass Sky-Bridges spanning the Corporate Alley
    [9.8, 16.8, 23.8].forEach((sz, idx) => {
      const bridgeY = 6.5 + (idx === 1 ? 0.55 : 0);
      addPart(alley, new THREE.BoxGeometry(11.6, 0.28, 2.2), mats.limestone, [0, bridgeY, sz], [0, 0, 0], true, true);
      addPart(alley, new THREE.BoxGeometry(11.4, 2.2, 0.10), mats.glassClear, [0, bridgeY + 1.24, sz + 1.05], [0, 0, 0], false, false);
      addPart(alley, new THREE.BoxGeometry(11.4, 2.2, 0.10), mats.glassClear, [0, bridgeY + 1.24, sz - 1.05], [0, 0, 0], false, false);
      addPart(alley, new THREE.BoxGeometry(11.6, 0.09, 2.3), mats.brass, [0, bridgeY - 0.14, sz], [0, 0, 0], false, false);
      addPart(alley, new THREE.BoxGeometry(11.6, 0.09, 2.3), mats.brass, [0, bridgeY + 2.35, sz], [0, 0, 0], false, false);
      [-3.8, -1.3, 1.3, 3.8].forEach(mx => {
        addPart(alley, new THREE.BoxGeometry(0.08, 2.25, 0.10), mats.champagneMetal, [mx, bridgeY + 1.24, sz + 1.05], [0, 0, 0], false, false);
      });
    });

    // Executive Entrance Vestibule Canopy right outside the glass double doors
    addPart(alley, new THREE.BoxGeometry(5.6, 0.18, 2.9), mats.limestone, [0, 3.68, 5.65], [0, 0, 0], true, true);
    addPart(alley, new THREE.BoxGeometry(5.68, 0.07, 2.98), mats.brass, [0, 3.59, 5.65], [0, 0, 0], false, false);
    [-2.55, 2.55].forEach(cx => {
      addPart(alley, new THREE.CylinderGeometry(0.09, 0.09, 3.65, 14), mats.champagneMetal, [cx, 1.82, 6.85], [0, 0, 0], true, true);
    });

    // Brass Executive Suite Header Plaque above the glass doors
    const headerSign = new THREE.MeshBasicMaterial({ map: createSignTexture(THREE, "EXECUTIVE SUITE", "FLOOR 24 · INTERVIEW PANEL", true) });
    addPart(alley, new THREE.BoxGeometry(2.75, 0.88, 0.08), mats.brass, [0, 4.18, 4.38], [0, 0, 0], false, false);
    addPart(alley, new THREE.PlaneGeometry(2.62, 0.78), headerSign, [0, 4.18, 4.43], [0, 0, 0], false, false);

    // Freestanding Glass Directory Monolith near the alley entrance
    const mono = new THREE.Group();
    mono.position.set(2.48, 0, 21.8);
    mono.rotation.y = -0.32;
    addPart(mono, new THREE.BoxGeometry(1.18, 2.15, 0.12), mats.glassClear, [0, 1.15, 0], [0, 0, 0], true, false);
    addPart(mono, new THREE.BoxGeometry(1.24, 0.14, 0.24), mats.brass, [0, 0.07, 0], [0, 0, 0], true, true);
    addPart(mono, new THREE.BoxGeometry(1.24, 0.06, 0.15), mats.brass, [0, 2.24, 0], [0, 0, 0], false, false);
    const monoSign = new THREE.MeshBasicMaterial({ map: createSignTexture(THREE, "INTERPREP", "TOWER · WALK STRAIGHT →", false) });
    addPart(mono, new THREE.PlaneGeometry(1.06, 0.42), monoSign, [0, 1.56, 0.07], [0, 0, 0], false, false);
    alley.add(mono);

    scene.add(alley);
  }

  function buildBoardroomEnvironment(THREE, mats) {
    // Bright Daytime Sky Backdrop & Glass City Skyline
    addPart(scene, new THREE.PlaneGeometry(54, 28), new THREE.MeshBasicMaterial({ map: createDaySkyTexture(THREE) }), [0, 8.2, -17], [0, 0, 0], false, false);
    const towerMat = new THREE.MeshStandardMaterial({
      color: 0xe8f1fa,
      map: createDayGlassFacadeTexture(THREE),
      roughness: 0.22,
      metalness: 0.28
    });
    [[-14, 9.5, -13.5, 3.0, 20], [-9.8, 7.2, -11.5, 2.6, 15], [-6.2, 10.6, -14.2, 3.2, 22], [-2.4, 6.4, -12, 2.5, 13.5], [1.4, 9.2, -13.6, 3.1, 19], [5.0, 7.5, -11.2, 2.4, 15.5], [8.5, 10.4, -14.2, 3.2, 21.5], [12.8, 7.0, -12.4, 2.8, 14.5]]
      .forEach(([x, y, z, w, h]) => addPart(scene, new THREE.BoxGeometry(w, h, 2.4), towerMat, [x, y - 1.5, z], [0, 0, 0], false, false));

    // Sunlit Boardroom Marble Floor & Pale Wool Carpet
    addPart(scene, new THREE.PlaneGeometry(18, 16), mats.marbleLight, [0, 0, -0.5], [-Math.PI / 2, 0, 0], false, true);
    addPart(scene, new THREE.BoxGeometry(8.4, 0.02, 5.8), mats.carpet, [0, 0.01, -0.3], [0, 0, 0], false, true);
    addPart(scene, new THREE.BoxGeometry(8.5, 0.016, 0.065), mats.brass, [0, 0.016, 2.6], [0, 0, 0], false, true);
    addPart(scene, new THREE.BoxGeometry(8.5, 0.016, 0.065), mats.brass, [0, 0.016, -3.2], [0, 0, 0], false, true);

    // Panoramic Side Glass Walls & Champagne-Metal Mullions
    [-5.6, 5.6].forEach(wx => {
      addPart(scene, new THREE.BoxGeometry(0.08, 4.6, 9.0), mats.glassClear, [wx, 2.3, -0.2], [0, 0, 0], false, false);
      [-4.2, -1.5, 1.2, 3.9].forEach(mz => addPart(scene, new THREE.BoxGeometry(0.16, 4.7, 0.14), mats.champagneMetal, [wx, 2.35, mz], [0, 0, 0], true, true));
      addPart(scene, new THREE.BoxGeometry(0.2, 0.35, 9.2), mats.limestone, [wx, 0.18, -0.2], [0, 0, 0], true, true);
    });

    // Panoramic Back Window overlooking the sunlit skyline
    addPart(scene, new THREE.BoxGeometry(11.4, 0.72, 0.35), mats.limestone, [0, 0.36, -4.6], [0, 0, 0], true, true);
    addPart(scene, new THREE.BoxGeometry(11.2, 4.0, 0.08), mats.glassClear, [0, 2.7, -4.6], [0, 0, 0], false, false);
    [-5.4, -2.7, 0, 2.7, 5.4].forEach(mx => addPart(scene, new THREE.BoxGeometry(0.14, 4.7, 0.16), mats.champagneMetal, [mx, 2.35, -4.6], [0, 0, 0], true, true));
    addPart(scene, new THREE.BoxGeometry(11.4, 0.06, 0.2), mats.brass, [0, 0.73, -4.55], [0, 0, 0], false, true);

    // Bright Ceiling & Suspended Architectural Halo Pendant Bar
    addPart(scene, new THREE.BoxGeometry(12.2, 0.25, 11.2), mats.ceilingWhite, [0, 4.85, -0.2], [0, 0, 0], false, true);
    addPart(scene, new THREE.BoxGeometry(6.4, 0.09, 1.65), mats.champagneMetal, [0, 4.68, 0.05], [0, 0, 0], false, false);
    addPart(scene, new THREE.BoxGeometry(5.2, 0.06, 0.14), mats.warmGlow, [0, 3.85, 0.05], [0, 0, 0], false, false);
    [-2.1, 2.1].forEach(rx => addPart(scene, new THREE.CylinderGeometry(0.015, 0.015, 0.85, 8), mats.brass, [rx, 4.28, 0.05], [0, 0, 0], false, false));

    // Executive Front Partition Wall with Acoustic Oak Slats & Double Glass Doors
    addPart(scene, new THREE.BoxGeometry(4.2, 4.8, 0.24), mats.limestone, [-3.85, 2.4, 4.2], [0, 0, 0], true, true);
    addPart(scene, new THREE.BoxGeometry(4.2, 4.8, 0.24), mats.limestone, [3.85, 2.4, 4.2], [0, 0, 0], true, true);
    addPart(scene, new THREE.BoxGeometry(3.6, 1.5, 0.26), mats.limestone, [0, 4.05, 4.2], [0, 0, 0], true, true);
    addPart(scene, new THREE.BoxGeometry(3.55, 0.1, 0.30), mats.brass, [0, 3.28, 4.2], [0, 0, 0], false, true);

    // Decorative vertical warm oak slats flanking the executive doorway
    [-4.8, -4.4, -4.0, -3.6, -3.2, -2.8, -2.4, 2.4, 2.8, 3.2, 3.6, 4.0, 4.4, 4.8].forEach(sx => {
      addPart(scene, new THREE.BoxGeometry(0.09, 4.4, 0.06), mats.wood, [sx, 2.2, 4.35], [0, 0, 0], true, true);
    });

    leftDoorPivot = new THREE.Group();
    leftDoorPivot.position.set(-1.62, 0, 4.2);
    addPart(leftDoorPivot, new THREE.BoxGeometry(1.6, 3.22, 0.09), mats.wood, [0.8, 1.61, 0], [0, 0, 0], true, true);
    addPart(leftDoorPivot, new THREE.BoxGeometry(1.06, 2.32, 0.11), mats.glassClear, [0.8, 1.65, 0], [0, 0, 0], false, false);
    addPart(leftDoorPivot, new THREE.CylinderGeometry(0.025, 0.025, 0.78, 10), mats.brass, [1.45, 1.4, 0.08], [0, 0, 0], false, false);
    scene.add(leftDoorPivot);

    rightDoorPivot = new THREE.Group();
    rightDoorPivot.position.set(1.62, 0, 4.2);
    addPart(rightDoorPivot, new THREE.BoxGeometry(1.6, 3.22, 0.09), mats.wood, [-0.8, 1.61, 0], [0, 0, 0], true, true);
    addPart(rightDoorPivot, new THREE.BoxGeometry(1.06, 2.32, 0.11), mats.glassClear, [-0.8, 1.65, 0], [0, 0, 0], false, false);
    addPart(rightDoorPivot, new THREE.CylinderGeometry(0.025, 0.025, 0.78, 10), mats.brass, [-1.45, 1.4, 0.08], [0, 0, 0], false, false);
    lockIndicator = addPart(rightDoorPivot, new THREE.SphereGeometry(0.052, 12, 12), new THREE.MeshBasicMaterial({ color: 0xc83e3b }), [-1.45, 1.42, 0.12], [0, 0, 0], false, false);
    scene.add(rightDoorPivot);

    // Sunlit Honey-Oak Executive Conference Table
    addPart(scene, new THREE.BoxGeometry(5.9, 0.11, 2.2), mats.wood, [0, 0.88, 0.05], [0, 0, 0], true, true);
    addPart(scene, new THREE.BoxGeometry(5.94, 0.032, 2.24), mats.brass, [0, 0.82, 0.05], [0, 0, 0], false, true);
    [-1.78, 1.78].forEach(lx => addPart(scene, new THREE.BoxGeometry(0.42, 0.81, 1.1), mats.champagneMetal, [lx, 0.405, 0.05], [0, 0, 0], true, true));

    // Indoor Ceramic Planters flanking window and door corners
    addPottedPlant(THREE, scene, -4.45, -3.55, 1.08, mats);
    addPottedPlant(THREE, scene, 4.45, -3.55, 1.08, mats);
    addPottedPlant(THREE, scene, -4.45, 2.95, 0.92, mats);
    addPottedPlant(THREE, scene, 4.45, 2.95, 0.92, mats);

    // Table Props: Brushed-silver laptops, cream folders, glass tumblers, carafe, brass nameplates
    const laptopMat = new THREE.MeshStandardMaterial({ color: 0xd0d6df, roughness: 0.25, metalness: 0.8 });
    const screenMat = new THREE.MeshBasicMaterial({ color: 0x3b6cb5 });
    const folderMat = new THREE.MeshStandardMaterial({ color: 0xf4f0e6, roughness: 0.65 });
    [-1.85, 0, 1.85].forEach((px, idx) => {
      const laptop = new THREE.Group();
      laptop.position.set(px, 0.945, -0.44);
      addPart(laptop, new THREE.BoxGeometry(0.48, 0.02, 0.34), laptopMat, [0, 0, 0], [0, 0, 0], true, true);
      addPart(laptop, new THREE.BoxGeometry(0.48, 0.3, 0.02), laptopMat, [0, 0.14, 0.16], [0.24, 0, 0], true, false);
      addPart(laptop, new THREE.BoxGeometry(0.44, 0.25, 0.022), screenMat, [0, 0.14, 0.155], [0.24, 0, 0], false, false);
      scene.add(laptop);
      addPart(scene, new THREE.BoxGeometry(0.3, 0.02, 0.38), folderMat, [px + 0.45, 0.945, -0.24], [0, (idx - 1) * 0.08, 0], true, true);
      addPart(scene, new THREE.CylinderGeometry(0.045, 0.04, 0.11, 12), mats.glassClear, [px - 0.42, 0.99, -0.2], [0, 0, 0], false, false);
      // Small brass nameplate prism
      addPart(scene, new THREE.BoxGeometry(0.34, 0.065, 0.05), mats.brass, [px, 0.968, 0.48], [-0.35, 0, 0], true, true);
    });
    // Center glass water carafe
    addPart(scene, new THREE.CylinderGeometry(0.055, 0.085, 0.28, 16), mats.glassClear, [-0.95, 1.075, 0.08], [0, 0, 0], false, false);
    addPart(scene, new THREE.CylinderGeometry(0.05, 0.08, 0.26, 16), mats.glassClear, [0.95, 1.065, 0.12], [0, 0, 0], false, false);
  }

  function buildAmbientDust(THREE) {
    const count = 90;
    const positions = new Float32Array(count * 3);
    for (let i = 0; i < count; i++) {
      positions[i * 3] = (Math.random() - 0.5) * 9.5;
      positions[i * 3 + 1] = 0.6 + Math.random() * 5.2;
      positions[i * 3 + 2] = -3.0 + Math.random() * 30.0;
    }
    const geo = new THREE.BufferGeometry();
    geo.setAttribute("position", new THREE.BufferAttribute(positions, 3));
    const mat = new THREE.PointsMaterial({
      color: 0xffffff,
      size: 0.065,
      transparent: true,
      opacity: 0.55
    });
    dustPoints = new THREE.Points(geo, mat);
    scene.add(dustPoints);
  }

  function buildInterviewers(THREE) {
    const configs = [
      { key: "hr", x: -1.85, z: -1.28, suit: 0x2a3b58, tie: 0x0d9488, skin: 0xcfa282, hair: 0xcbd2dc, glasses: true, beard: false },
      { key: "banker", x: 0, z: -1.34, suit: 0x1e2c44, tie: 0xb88428, skin: 0xd4a88a, hair: 0x8e98aa, glasses: false, beard: false },
      { key: "audit", x: 1.85, z: -1.28, suit: 0x333c4d, tie: 0x9c6d1b, skin: 0xc49574, hair: 0x262d38, glasses: true, beard: true }
    ];

    configs.forEach(p => {
      const root = new THREE.Group();
      root.position.set(p.x, 0, p.z);
      const suitMat = new THREE.MeshStandardMaterial({ color: p.suit, roughness: 0.62, metalness: 0.08 });
      const chairMat = new THREE.MeshStandardMaterial({ color: 0xe6e2da, roughness: 0.65, metalness: 0.08 });
      const shirtMat = new THREE.MeshStandardMaterial({ color: 0xfbfaf6, roughness: 0.7 });
      const tieMat = new THREE.MeshStandardMaterial({ color: p.tie, roughness: 0.42, metalness: 0.2 });
      const skinMat = new THREE.MeshStandardMaterial({ color: p.skin, roughness: 0.56 });
      const hairMat = new THREE.MeshStandardMaterial({ color: p.hair, roughness: 0.78 });

      addPart(root, new THREE.BoxGeometry(0.82, 1.32, 0.11), chairMat, [0, 1.34, -0.34], [0, 0, 0], true, true);

      const torsoGroup = new THREE.Group();
      torsoGroup.position.set(0, 0.92, 0);
      addPart(torsoGroup, new THREE.CylinderGeometry(0.29, 0.34, 0.84, 18), suitMat, [0, 0.36, 0], [0, 0, 0], true, true);
      addPart(torsoGroup, new THREE.BoxGeometry(0.17, 0.34, 0.07), shirtMat, [0, 0.61, 0.26], [0, 0, 0], false, true);
      addPart(torsoGroup, new THREE.BoxGeometry(0.055, 0.29, 0.04), tieMat, [0, 0.55, 0.29], [0, 0, 0], false, false);

      const leftArmGroup = new THREE.Group();
      leftArmGroup.position.set(-0.34, 0.68, 0.02);
      addPart(leftArmGroup, new THREE.CylinderGeometry(0.078, 0.07, 0.34, 12), suitMat, [0, -0.17, 0.04], [0.22, 0, 0], true, true);
      const leftForearm = new THREE.Group();
      leftForearm.position.set(0, -0.33, 0.08);
      addPart(leftForearm, new THREE.CylinderGeometry(0.068, 0.055, 0.32, 12), suitMat, [0, -0.14, 0.12], [1.18, 0, 0], true, true);
      leftArmGroup.add(leftForearm);
      torsoGroup.add(leftArmGroup);

      const rightArmGroup = new THREE.Group();
      rightArmGroup.position.set(0.34, 0.68, 0.02);
      addPart(rightArmGroup, new THREE.CylinderGeometry(0.078, 0.07, 0.34, 12), suitMat, [0, -0.17, 0.04], [0.22, 0, 0], true, true);
      const rightForearm = new THREE.Group();
      rightForearm.position.set(0, -0.33, 0.08);
      addPart(rightForearm, new THREE.CylinderGeometry(0.068, 0.055, 0.32, 12), suitMat, [0, -0.14, 0.12], [1.18, 0, 0], true, true);
      rightArmGroup.add(rightForearm);
      torsoGroup.add(rightArmGroup);

      const headGroup = new THREE.Group();
      headGroup.position.set(0, 0.98, 0.03);
      addPart(headGroup, new THREE.SphereGeometry(0.205, 22, 22), skinMat, [0, 0, 0], [0, 0, 0], true, true);
      addPart(headGroup, new THREE.SphereGeometry(0.215, 18, 14, 0, Math.PI * 2, 0, Math.PI * 0.56), hairMat, [0, 0.03, -0.02], [-0.18, 0, 0], true, true);
      if (p.glasses) {
        const gm = new THREE.MeshStandardMaterial({ color: 0xb88428, metalness: 0.8, roughness: 0.25 });
        [-0.07, 0.07].forEach(gx => addPart(headGroup, new THREE.TorusGeometry(0.042, 0.007, 8, 20), gm, [gx, 0.01, 0.2], [0, 0, 0], false, false));
        addPart(headGroup, new THREE.BoxGeometry(0.045, 0.007, 0.01), gm, [0, 0.01, 0.2], [0, 0, 0], false, false);
      }
      if (p.beard) {
        addPart(headGroup, new THREE.SphereGeometry(0.202, 16, 12, 0, Math.PI * 2, Math.PI * 0.58, Math.PI * 0.38), hairMat, [0, -0.03, 0.015], [0, 0, 0], false, true);
      }
      torsoGroup.add(headGroup);
      root.add(torsoGroup);

      const sp = new THREE.SpotLight(0xfff1d6, 0.45, 9, Math.PI * 0.25, 0.7, 1.1);
      sp.position.set(p.x, 3.85, p.z + 1.0);
      sp.target.position.set(p.x, 1.35, p.z);
      scene.add(sp);
      scene.add(sp.target);
      scene.add(root);

      personaRigs[p.key] = { root, torso: torsoGroup, head: headGroup, leftArm: leftArmGroup, leftForearm, rightArm: rightArmGroup, rightForearm };
      spotLights[p.key] = sp;
    });
  }

  function initBoardroom3D(onFallback) {
    const canvas = document.getElementById("boardroom-canvas");
    try {
      const THREE = window.THREE;
      if (!THREE) throw new Error("Three.js unavailable");

      scene = new THREE.Scene();
      scene.background = new THREE.Color(0xcde0f5);
      scene.fog = new THREE.FogExp2(0xe1ecf7, 0.0135);

      camera = new THREE.PerspectiveCamera(46, window.innerWidth / window.innerHeight, 0.1, 80);
      camera.position.set(cameraTargetPos.x, cameraTargetPos.y, cameraTargetPos.z);

      const isSmallScreen = window.innerWidth < 768;
      renderer = new THREE.WebGLRenderer({ canvas, antialias: !isSmallScreen, powerPreference: "high-performance" });
      renderer.setSize(window.innerWidth, window.innerHeight);
      renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, isSmallScreen ? 1.35 : 1.75));
      renderer.toneMapping = THREE.ACESFilmicToneMapping;
      renderer.toneMappingExposure = 1.02;
      renderer.shadowMap.enabled = true;
      renderer.shadowMap.type = THREE.PCFSoftShadowMap;

      canvas.addEventListener("webglcontextlost", ev => {
        ev.preventDefault();
        threeReady = false;
        if (onFallback) onFallback(true);
      }, false);

      // Bright Architectural Daylight Rig
      scene.add(new THREE.HemisphereLight(0xf6faff, 0xd8d0c4, 1.08));

      const sunLight = new THREE.DirectionalLight(0xfff4df, 1.65);
      sunLight.position.set(-7.5, 16.0, 14.0);
      sunLight.castShadow = true;
      const shadowRes = isSmallScreen ? 512 : 1024;
      sunLight.shadow.mapSize.width = shadowRes;
      sunLight.shadow.mapSize.height = shadowRes;
      sunLight.shadow.camera.near = 2;
      sunLight.shadow.camera.far = 48;
      sunLight.shadow.camera.left = -12;
      sunLight.shadow.camera.right = 12;
      sunLight.shadow.camera.top = 24;
      sunLight.shadow.camera.bottom = -14;
      sunLight.shadow.bias = -0.0007;
      scene.add(sunLight);

      const skyFill = new THREE.DirectionalLight(0xb9d6f7, 0.68);
      skyFill.position.set(5, 8, -10);
      scene.add(skyFill);

      const warmTableGlow = new THREE.PointLight(0xffe8bf, 0.55, 10);
      warmTableGlow.position.set(0, 3.4, 0.05);
      scene.add(warmTableGlow);

      const mats = {
        limestone: new THREE.MeshStandardMaterial({ color: 0xf1f3f6, roughness: 0.72, metalness: 0.04 }),
        ceilingWhite: new THREE.MeshStandardMaterial({ color: 0xf7f9fc, roughness: 0.85, metalness: 0.02 }),
        marbleLight: new THREE.MeshStandardMaterial({ color: 0xeef2f7, roughness: 0.28, metalness: 0.08 }),
        paver: new THREE.MeshStandardMaterial({ map: createPaverTexture(THREE), roughness: 0.58, metalness: 0.05 }),
        carpet: new THREE.MeshStandardMaterial({ color: 0xdce3ed, roughness: 0.94, metalness: 0.02 }),
        wood: new THREE.MeshStandardMaterial({ map: createOakTexture(THREE), roughness: 0.42, metalness: 0.05 }),
        brass: new THREE.MeshStandardMaterial({ color: 0xc2933f, roughness: 0.26, metalness: 0.82 }),
        champagneMetal: new THREE.MeshStandardMaterial({ color: 0xc7cdd6, roughness: 0.34, metalness: 0.65 }),
        warmGlow: new THREE.MeshBasicMaterial({ color: 0xfff0c8 }),
        glassClear: new THREE.MeshPhysicalMaterial({
          color: 0xdaf0ff,
          transparent: true,
          opacity: 0.28,
          roughness: 0.06,
          metalness: 0.08,
          reflectivity: 0.9
        }),
        ceramic: new THREE.MeshStandardMaterial({ color: 0xf3f2ee, roughness: 0.45 }),
        soil: new THREE.MeshStandardMaterial({ color: 0x5c4e3e, roughness: 0.96 }),
        trunk: new THREE.MeshStandardMaterial({ color: 0x7c6248, roughness: 0.88 }),
        leafLight: new THREE.MeshStandardMaterial({ color: 0x62a86b, roughness: 0.72 }),
        leafMid: new THREE.MeshStandardMaterial({ color: 0x4b8f56, roughness: 0.75 }),
        leafDark: new THREE.MeshStandardMaterial({ color: 0x3b7646, roughness: 0.78 })
      };

      buildBoardroomEnvironment(THREE, mats);
      buildCorporateAlley(THREE, mats);
      buildInterviewers(THREE);
      buildAmbientDust(THREE);

      threeReady = true;
      animateLoop();
    } catch (err) {
      threeReady = false;
      if (onFallback) onFallback(true);
    }
  }

  function setDoorUnlocked(unlocked) {
    doorUnlockedState = Boolean(unlocked);
    if (lockIndicator) lockIndicator.material.color.setHex(unlocked ? 0x0d8a64 : 0xc83e3b);
  }

  function getBoardroomZ() {
    const w = window.innerWidth;
    return w <= 600 ? 5.65 : w <= 900 ? 4.65 : 3.65;
  }

  /* ================= SCROLL-DRIVEN ALLEY JOURNEY ================= */
  function setScrollProgress(rawProgress) {
    if (entranceAnim.running || !threeReady) return;
    const p = clamp01(rawProgress);

    // 0 -> 0.70 : Corporate Alley & Atrium walk up to the executive door
    if (p <= 0.70) {
      const alleyT = easeInOutCubic(p / 0.70);
      cameraTargetPos.x = 0;
      cameraTargetPos.y = lerp(2.32, 1.98, alleyT);
      cameraTargetPos.z = lerp(ALLEY_START_Z, DOOR_STOP_Z, alleyT);
      cameraLookTarget.x = 0;
      cameraLookTarget.y = lerp(2.05, 1.65, alleyT);
      cameraLookTarget.z = lerp(6.2, 1.2, alleyT);
      if (leftDoorPivot && rightDoorPivot) {
        leftDoorPivot.rotation.y = 0;
        rightDoorPivot.rotation.y = 0;
      }
      return;
    }

    // 0.70 -> 1.00 : Door threshold -> inside sunlit boardroom (only opens when unlocked)
    const entryT = easeInOutCubic((p - 0.70) / 0.30);
    if (doorUnlockedState) {
      if (leftDoorPivot && rightDoorPivot) {
        leftDoorPivot.rotation.y = -entryT * 1.48;
        rightDoorPivot.rotation.y = entryT * 1.48;
      }
      cameraTargetPos.x = 0;
      cameraTargetPos.y = lerp(1.98, 2.08, entryT);
      cameraTargetPos.z = lerp(DOOR_STOP_Z, getBoardroomZ(), entryT);
      cameraLookTarget.x = 0;
      cameraLookTarget.y = lerp(1.65, 1.85, entryT);
      cameraLookTarget.z = lerp(1.2, -1.15, entryT);
    } else {
      if (leftDoorPivot && rightDoorPivot) {
        leftDoorPivot.rotation.y = 0;
        rightDoorPivot.rotation.y = 0;
      }
      // Subtle gentle nudge toward locked glass door so user sees the panel waiting inside
      cameraTargetPos.x = 0;
      cameraTargetPos.y = 1.98;
      cameraTargetPos.z = lerp(DOOR_STOP_Z, 6.25, entryT);
      cameraLookTarget.x = 0;
      cameraLookTarget.y = 1.68;
      cameraLookTarget.z = lerp(1.2, -0.5, entryT);
    }
  }

  function resetToOutsideDoor() {
    entranceAnim.running = false;
    activeSpeakerKey = null;
    if (leftDoorPivot && rightDoorPivot) {
      leftDoorPivot.rotation.y = 0;
      rightDoorPivot.rotation.y = 0;
    }
    cameraTargetPos.x = 0;
    cameraTargetPos.y = 2.32;
    cameraTargetPos.z = ALLEY_START_Z;
    cameraLookTarget.x = 0;
    cameraLookTarget.y = 2.05;
    cameraLookTarget.z = 6.2;
  }

  function applyEntranceProgress(p) {
    const smoothAlley = easeInOutCubic(clamp01(p / 0.62));
    const doorT = easeInOutCubic(clamp01((p - 0.50) / 0.30));
    const insideT = easeInOutCubic(clamp01((p - 0.62) / 0.38));

    if (leftDoorPivot && rightDoorPivot) {
      leftDoorPivot.rotation.y = -doorT * 1.48;
      rightDoorPivot.rotation.y = doorT * 1.48;
    }

    if (p <= 0.62) {
      cameraTargetPos.x = 0;
      cameraTargetPos.y = lerp(2.32, 1.98, smoothAlley);
      cameraTargetPos.z = lerp(ALLEY_START_Z, DOOR_STOP_Z, smoothAlley);
      cameraLookTarget.x = 0;
      cameraLookTarget.y = lerp(2.05, 1.65, smoothAlley);
      cameraLookTarget.z = lerp(6.2, 1.2, smoothAlley);
    } else {
      cameraTargetPos.x = 0;
      cameraTargetPos.y = lerp(1.98, 2.08, insideT);
      cameraTargetPos.z = lerp(DOOR_STOP_Z, getBoardroomZ(), insideT);
      cameraLookTarget.x = 0;
      cameraLookTarget.y = lerp(1.65, 1.85, insideT);
      cameraLookTarget.z = lerp(1.2, -1.15, insideT);
    }
  }

  function playThreeSecondEntrance(onProgress, onComplete) {
    if (prefersReducedMotion()) {
      applyEntranceProgress(1);
      if (onProgress) onProgress(1);
      if (onComplete) onComplete();
      return;
    }
    entranceAnim = { running: true, startedAt: performance.now(), onComplete };
    function step(now) {
      if (!entranceAnim.running) return;
      const raw = Math.min(1, (now - entranceAnim.startedAt) / ENTRANCE_MS);
      applyEntranceProgress(raw);
      if (onProgress) onProgress(raw);
      if (raw < 1) requestAnimationFrame(step);
      else {
        entranceAnim.running = false;
        if (onComplete) onComplete();
      }
    }
    requestAnimationFrame(step);
  }

  function skipEntrance() {
    entranceAnim.running = false;
    applyEntranceProgress(1);
    const cb = entranceAnim.onComplete;
    entranceAnim.onComplete = null;
    if (cb) cb();
  }

  function getInterviewSlotCenterPct() {
    const slot = document.querySelector(".iv-interviewer-slot");
    if (slot) {
      const r = slot.getBoundingClientRect();
      if (r.height > 40 && window.innerHeight > 0) {
        return clamp01((r.top + r.height * 0.52) / window.innerHeight);
      }
    }
    return 0.54;
  }

  function focusBoardroom(speakingKey) {
    activeSpeakerKey = speakingKey || null;
    if (leftDoorPivot && rightDoorPivot) {
      leftDoorPivot.rotation.y = -1.48;
      rightDoorPivot.rotation.y = 1.48;
    }

    const inInterview3D = Boolean(speakingKey && document.body.classList.contains("interview-locked") && !document.body.classList.contains("interview-2d"));
    if (inInterview3D) {
      // Wide executive boardroom shot showing ALL 3 interviewers side-by-side at the same time!
      const w = window.innerWidth;
      const h = window.innerHeight;
      const aspect = Math.max(0.45, w / Math.max(1, h));
      // Keep all three seats (-1.85, 0, +1.85) comfortably inside the central viewport between side cards
      const distZ = aspect < 0.7 ? 7.65 : aspect < 1.0 ? 6.45 : aspect < 1.35 ? 5.65 : 4.85;
      const slotCenterPct = getInterviewSlotCenterPct();
      const halfSpan = (distZ + 1.30) * Math.tan((46 * Math.PI) / 360);
      const ndcY = 1 - 2 * slotCenterPct;
      const targetMidY = 1.56;
      const lookY = targetMidY - ndcY * halfSpan;

      cameraTargetPos.x = 0;
      cameraTargetPos.y = 2.02;
      cameraTargetPos.z = distZ;
      cameraLookTarget.x = 0;
      cameraLookTarget.y = lookY;
      cameraLookTarget.z = -1.30;
    } else {
      cameraTargetPos.x = 0;
      cameraTargetPos.y = 2.08;
      cameraTargetPos.z = getBoardroomZ();
      cameraLookTarget.x = 0;
      cameraLookTarget.y = window.innerWidth <= 600 ? 2.05 : 1.85;
      cameraLookTarget.z = -1.15;
    }

    ["hr", "banker", "audit"].forEach(k => {
      if (spotLights[k]) {
        spotLights[k].intensity = k === speakingKey ? 1.55 : 0.62;
        spotLights[k].color.setHex(k === speakingKey && inInterview3D ? PERSONA_ACCENTS[k] : 0xfff4df);
      }
    });
  }

  let hitFlashTimer = null;
  function triggerHitFlash(key) {
    const k = key || activeSpeakerKey;
    const sp = k ? spotLights[k] : null;
    if (!sp || prefersReducedMotion()) return;
    sp.color.setHex(0xc62828);
    sp.intensity = 2.35;
    if (hitFlashTimer) clearTimeout(hitFlashTimer);
    hitFlashTimer = setTimeout(() => {
      if (sp) {
        const inInterview3D = Boolean(document.body.classList.contains("interview-locked") && !document.body.classList.contains("interview-2d"));
        sp.color.setHex(k === activeSpeakerKey && inInterview3D ? PERSONA_ACCENTS[k] : 0xfff1d6);
        sp.intensity = k === activeSpeakerKey ? 1.45 : 0.36;
      }
    }, 480);
  }

  function setPanelReaction(key, type) {
    panelReaction = { key: key || activeSpeakerKey, type, startedAt: performance.now() };
  }

  function animateLoop() {
    if (!threeReady) return;
    requestAnimationFrame(animateLoop);
    const now = performance.now();
    const t = now * 0.001;
    const reduced = prefersReducedMotion();
    const parallax = reduced || entranceAnim.running || activeSpeakerKey ? 0 : 1;
    const smoothSpeed = reduced ? 1 : activeSpeakerKey ? 0.075 : 0.045;

    camera.position.x = lerp(camera.position.x, cameraTargetPos.x + mouseOffset.x * 0.22 * parallax, smoothSpeed);
    camera.position.y = lerp(camera.position.y, cameraTargetPos.y + mouseOffset.y * 0.1 * parallax, smoothSpeed);
    camera.position.z = lerp(camera.position.z, cameraTargetPos.z, smoothSpeed);
    currentLook.x = lerp(currentLook.x, cameraLookTarget.x, smoothSpeed);
    currentLook.y = lerp(currentLook.y, cameraLookTarget.y, smoothSpeed);
    currentLook.z = lerp(currentLook.z, cameraLookTarget.z, smoothSpeed);
    camera.lookAt(currentLook.x, currentLook.y, currentLook.z);

    if (dustPoints && !reduced) {
      dustPoints.position.y = Math.sin(t * 0.35) * 0.18;
      dustPoints.rotation.y = Math.sin(t * 0.12) * 0.015;
    }

    ["hr", "banker", "audit"].forEach((key, idx) => {
      const rig = personaRigs[key];
      if (!rig) return;
      const isSpeaking = key === activeSpeakerKey;
      const age = (now - panelReaction.startedAt) / 1000;
      const isReacting = panelReaction.key === key && age < 3.2;
      const isStrongNod = isReacting && panelReaction.type === "strong";
      const isWeakFold = isReacting && panelReaction.type === "weak";

      const idleBreath = reduced ? 0 : Math.sin(t * 1.15 + idx * 1.6) * 0.012;
      rig.torso.rotation.x = lerp(rig.torso.rotation.x, isSpeaking && !isWeakFold ? 0.13 : idleBreath, 0.07);
      rig.torso.position.z = lerp(rig.torso.position.z, isSpeaking && !isWeakFold ? 0.075 : 0, 0.07);

      let headPitch = reduced ? 0 : Math.sin(t * 0.8 + idx) * 0.025;
      let headYaw = reduced ? 0 : Math.sin(t * 0.45 + idx * 2) * 0.05;
      if (isStrongNod && !reduced) {
        headPitch = Math.sin(age * 6.5) * 0.16 * Math.max(0, 1 - age / 2.2);
        headYaw = 0;
      } else if (isSpeaking) {
        headYaw = 0;
      }
      rig.head.rotation.x = lerp(rig.head.rotation.x, headPitch, 0.12);
      rig.head.rotation.y = lerp(rig.head.rotation.y, headYaw, 0.08);

      rig.leftArm.rotation.x = lerp(rig.leftArm.rotation.x, isWeakFold ? -0.38 : 0.04, 0.08);
      rig.leftArm.rotation.z = lerp(rig.leftArm.rotation.z, isWeakFold ? 0.36 : 0, 0.08);
      rig.leftForearm.rotation.y = lerp(rig.leftForearm.rotation.y, isWeakFold ? 1.18 : 0, 0.08);
      rig.leftForearm.rotation.x = lerp(rig.leftForearm.rotation.x, isWeakFold ? 0.32 : 0, 0.08);

      rig.rightArm.rotation.x = lerp(rig.rightArm.rotation.x, isWeakFold ? -0.44 : 0.04, 0.08);
      rig.rightArm.rotation.z = lerp(rig.rightArm.rotation.z, isWeakFold ? -0.36 : 0, 0.08);
      rig.rightForearm.rotation.y = lerp(rig.rightForearm.rotation.y, isWeakFold ? -1.18 : 0, 0.08);
      rig.rightForearm.rotation.x = lerp(rig.rightForearm.rotation.x, isWeakFold ? 0.25 : 0, 0.08);
    });

    renderer.render(scene, camera);
    if (global.BoardroomUI) global.BoardroomUI.updateOverlays(camera, threeReady);
  }

  let lastW = 0, lastH = 0;
  function handleResize() {
    if (!threeReady || !renderer || !camera) return;
    const w = Math.max(1, window.innerWidth);
    const h = Math.max(1, window.innerHeight);
    if (w === lastW && h === lastH) return;
    lastW = w;
    lastH = h;
    camera.aspect = w / h;
    camera.updateProjectionMatrix();
    renderer.setSize(w, h);
  }

  global.Boardroom3D = {
    init: initBoardroom3D,
    setDoorUnlocked,
    setScrollProgress,
    resetToOutsideDoor,
    playThreeSecondEntrance,
    skipEntrance,
    focusBoardroom,
    triggerHitFlash,
    setPanelReaction,
    handleResize,
    prefersReducedMotion,
    setMouseParallax: (nx, ny) => { mouseOffset.x = nx; mouseOffset.y = ny; },
    getPersonaPositions: () => ({ hr: -1.85, banker: 0, audit: 1.85 })
  };
})(window);
