/* =====================================================================
   MARIA BAG — logo3d.js
   Logo infini/boucle en 3D (Three.js) : rotation continue + parallaxe
   au curseur + rendu métal doré/champagne avec éclairage studio.
   Ce script est autonome et n'interfère pas avec main.js.
   ===================================================================== */

(() => {
  "use strict";

  const container = document.getElementById("logo3d-container");
  const canvas = document.getElementById("logo3d-canvas");

  // Si Three.js n'a pas chargé (CDN bloqué, etc.), on abandonne sans
  // casser le reste du site.
  if (!container || !canvas || typeof THREE === "undefined") return;

  let scene, camera, renderer, logoMesh;
  let mouseX = 0, mouseY = 0;
  let targetRotationX = 0, targetRotationY = 0;
  let frameId = null;

  const params = {
    autoRotateSpeed: 0.004,
    tiltStrength: 0.35,
  };

  const reduceMotion = window.matchMedia(
    "(prefers-reduced-motion: reduce)"
  ).matches;

  init();
  animate();

  function init() {
    scene = new THREE.Scene();
    scene.background = null;

    const width = container.clientWidth || 320;
    const height = container.clientHeight || 320;

    camera = new THREE.PerspectiveCamera(35, width / height, 0.1, 100);
    camera.position.set(0, 0, 9);

    renderer = new THREE.WebGLRenderer({
      canvas,
      antialias: true,
      alpha: true,
    });
    renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
    renderer.setSize(width, height);
    if (renderer.outputEncoding !== undefined) {
      renderer.outputEncoding = THREE.sRGBEncoding;
    }
    renderer.toneMapping = THREE.ACESFilmicToneMapping;
    renderer.toneMappingExposure = 1.15;

    setupLights();
    createLogoMesh();

    window.addEventListener("resize", onWindowResize);
    window.addEventListener("mousemove", onMouseMove);
    window.addEventListener("touchmove", onTouchMove, { passive: true });

    // Pause le rendu quand le Hero n'est pas visible (perf mobile / scroll)
    if ("IntersectionObserver" in window) {
      const observer = new IntersectionObserver(
        (entries) => {
          entries.forEach((entry) => {
            if (entry.isIntersecting) {
              if (!frameId) animate();
            } else if (frameId) {
              cancelAnimationFrame(frameId);
              frameId = null;
            }
          });
        },
        { threshold: 0.05 }
      );
      observer.observe(container);
    }
  }

  function setupLights() {
    const ambient = new THREE.AmbientLight(0xfff3e0, 0.35);
    scene.add(ambient);

    const keyLight = new THREE.DirectionalLight(0xffe9c4, 2.2);
    keyLight.position.set(5, 6, 7);
    scene.add(keyLight);

    const fillLight = new THREE.DirectionalLight(0xffffff, 0.9);
    fillLight.position.set(-6, -2, 4);
    scene.add(fillLight);

    const rimLight = new THREE.DirectionalLight(0xfff5e6, 1.6);
    rimLight.position.set(-3, 4, -6);
    scene.add(rimLight);

    const spot = new THREE.PointLight(0xffffff, 1.2, 20);
    spot.position.set(0, 3, 5);
    scene.add(spot);
  }

  function createLogoMesh() {
    // TorusKnot (p=2, q=3) : forme proche du symbole infini / boucle
    // à double anneau du logo Maria Bag.
    const geometry = new THREE.TorusKnotGeometry(1.8, 0.42, 220, 32, 2, 3);

    const material = new THREE.MeshPhysicalMaterial({
      color: 0xd4af7a,
      metalness: 1.0,
      roughness: 0.28,
      reflectivity: 1.0,
      clearcoat: 0.35,
      clearcoatRoughness: 0.25,
      envMapIntensity: 1.4,
    });

    logoMesh = new THREE.Mesh(geometry, material);
    logoMesh.rotation.x = Math.PI * 0.5;
    scene.add(logoMesh);

    const envTexture = generateStudioEnvironment();
    scene.environment = envTexture;
    material.envMap = envTexture;
    material.needsUpdate = true;
  }

  // Texture d'environnement "studio" procédurale (pas de fichier externe)
  function generateStudioEnvironment() {
    const size = 256;
    const canvasEnv = document.createElement("canvas");
    canvasEnv.width = size;
    canvasEnv.height = size;
    const ctx = canvasEnv.getContext("2d");

    const gradient = ctx.createLinearGradient(0, 0, 0, size);
    gradient.addColorStop(0, "#fff8ec");
    gradient.addColorStop(0.45, "#e8d9c0");
    gradient.addColorStop(0.55, "#3a3226");
    gradient.addColorStop(1, "#0d0b08");
    ctx.fillStyle = gradient;
    ctx.fillRect(0, 0, size, size);

    const texture = new THREE.CanvasTexture(canvasEnv);
    texture.mapping = THREE.EquirectangularReflectionMapping;
    if (texture.encoding !== undefined) texture.encoding = THREE.sRGBEncoding;
    return texture;
  }

  function onWindowResize() {
    const width = container.clientWidth;
    const height = container.clientHeight;
    if (!width || !height) return;
    camera.aspect = width / height;
    camera.updateProjectionMatrix();
    renderer.setSize(width, height);
  }

  function onMouseMove(event) {
    mouseX = (event.clientX / window.innerWidth) * 2 - 1;
    mouseY = (event.clientY / window.innerHeight) * 2 - 1;
  }

  function onTouchMove(event) {
    if (!event.touches || !event.touches[0]) return;
    const touch = event.touches[0];
    mouseX = (touch.clientX / window.innerWidth) * 2 - 1;
    mouseY = (touch.clientY / window.innerHeight) * 2 - 1;
  }

  function animate() {
    frameId = requestAnimationFrame(animate);

    if (!reduceMotion) {
      logoMesh.rotation.z += params.autoRotateSpeed;
    }

    targetRotationY += (mouseX * params.tiltStrength - targetRotationY) * 0.05;
    targetRotationX += (mouseY * params.tiltStrength - targetRotationX) * 0.05;

    logoMesh.rotation.y = targetRotationY;
    logoMesh.rotation.x = Math.PI * 0.5 + targetRotationX * 0.5;

    renderer.render(scene, camera);
  }
})();
