/* Interactive building viewer (three.js r147 classic build, no modules, works from file://).
 *
 * Model files: static/models/<id>.js sets window.BLD[id] = base64(gzip(payload)), see
 * scripts/models/export_model.py. The payload holds the URDF tree (links, joints with limits, visuals that
 * share int16 meshes) and per-part colours for four looks: RGB (the build's own material colours),
 * geometry (porcelain), semantic (class from the part's name) and instance (one colour per URDF link).
 *
 * Each building is drawn as TWO skinned meshes (opaque, glass): every part is baked into one buffer at its rest pose,
 * each moving URDF link is a bone, so articulation, the four looks (per-vertex colours) and the moving-part highlight
 * cost a few draw calls whatever the part count. In the RGB look the opaque parts carry surface textures
 * (static/js/pbr_tex.js, scripts/models/textures.py: the CC0 sets of the Blender renders, picked per material by the
 * same name rules), box-projected at real size and tinted by the part's colour, in a texture array (WebGL2).
 *
 *   var v = new BldViewer(containerEl, {onload: fn});
 *   v.load(id); v.setLook('rgb'|'geometry'|'semantic'|'instance'); v.setArticulation(t in [0,1]);
 */
(function () {
  'use strict';
  THREE.ColorManagement.legacyMode = false;   // setRGB takes linear values; hex/CSS colours are sRGB

  var PORCELAIN = [0.50, 0.68, 0.95];
  var HILITE = [1.0, 0.36, 0.06];
  var MODEL_DIR = window.BLD_MODEL_DIR || 'static/models/';
  var PBR = window.PBR || null;

  // the surface textures as one array texture: R = the albedo's luminance (sRGB-coded), G = the joint mask. The
  // images are data URLs, so their pixels can be read even on a page opened from file://
  var pbrTex = null, pbrWaiting = [];
  function pbrTexture(renderer, cb) {
    if (pbrTex) { cb(pbrTex); return; }
    pbrWaiting.push(cb);
    if (pbrWaiting.length > 1) return;
    var R = PBR.res, n = PBR.names.length, data = new Uint8Array(R * R * 4 * n), left = 2 * n;
    var cv = document.createElement('canvas');
    cv.width = cv.height = R;
    var cx = cv.getContext('2d', {willReadFrequently: true});
    function done() {
      if (--left > 0) return;
      var t = new THREE.DataArrayTexture(data, R, R, n);
      t.format = THREE.RGBAFormat;
      t.type = THREE.UnsignedByteType;
      t.wrapS = t.wrapT = THREE.RepeatWrapping;
      t.minFilter = THREE.LinearMipmapLinearFilter;
      t.magFilter = THREE.LinearFilter;
      t.generateMipmaps = true;
      t.anisotropy = renderer.capabilities.getMaxAnisotropy();
      t.needsUpdate = true;
      pbrTex = t;
      pbrWaiting.forEach(function (f) { f(t); });
      pbrWaiting = [];
    }
    function put(url, layer, ch) {
      if (!url) { done(); return; }
      var im = new Image();
      im.onload = function () {
        cx.clearRect(0, 0, R, R);
        cx.drawImage(im, 0, 0, R, R);
        var px = cx.getImageData(0, 0, R, R).data, base = layer * R * R * 4;
        for (var i = 0; i < R * R; i++) data[base + 4 * i + ch] = px[4 * i];
        done();
      };
      im.onerror = done;
      im.src = url;
    }
    for (var k = 0; k < n; k++) { put(PBR.lum[k], k, 0); put(PBR.mask[k], k, 1); }
  }

  // MeshStandardMaterial + box projection (as bsdk_v4.export.pbr.box_uv: each face on the axis plane it faces most,
  // in metres, in the part's own frame, mirrored on the far side) + tint (as pbr.tinted_albedo: units = colour x
  // luminance / the units' mean; on a jointed set the joints keep the set's joint colour)
  function pbrShader(shader) {
    var n = PBR.names.length;
    shader.uniforms.pbrTex = {value: pbrTex};
    shader.uniforms.pbrSize = {value: PBR.size.map(function (z) { return new THREE.Vector2(z[0], z[1]); })};
    shader.uniforms.pbrUnit = {value: PBR.unit};
    shader.uniforms.pbrJoint = {value: PBR.joint};
    shader.uniforms.pbrJointed = {value: PBR.jointed};
    shader.uniforms.pbrRough = {value: PBR.rough};
    shader.uniforms.pbrJcol = {value: PBR.jcol.map(function (c) { return new THREE.Vector3(c[0], c[1], c[2]); })};
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', '#include <common>\nattribute vec2 pbr;\nvarying vec3 vPbrPos;\nflat varying float vPbrLayer;')
      .replace('#include <begin_vertex>', '#include <begin_vertex>\n{ float c = cos(pbr.y), s = sin(pbr.y);\n' +
               '  vPbrPos = vec3(c * position.x + s * position.y, -s * position.x + c * position.y, position.z);\n' +
               '  vPbrLayer = pbr.x; }');
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', '#include <common>\n#define PBR_N ' + n + '\n' +
               'uniform highp sampler2DArray pbrTex;\nuniform vec2 pbrSize[PBR_N];\nuniform float pbrUnit[PBR_N];\n' +
               'uniform float pbrJoint[PBR_N];\nuniform float pbrJointed[PBR_N];\nuniform float pbrRough[PBR_N];\n' +
               'uniform vec3 pbrJcol[PBR_N];\nvarying vec3 vPbrPos;\nflat varying float vPbrLayer;\nint pbrL = -1;')
      .replace('#include <color_fragment>', '#include <color_fragment>\n' +
               'if (vPbrLayer > -0.5) {\n' +
               '  pbrL = int(vPbrLayer + 0.5);\n' +
               '  vec3 fn = normalize(cross(dFdx(vPbrPos), dFdy(vPbrPos)));\n' +
               '  vec3 an = abs(fn);\n' +
               '  vec2 uv; float sg = 1.0;\n' +
               '  if (an.x >= an.y && an.x >= an.z) { uv = vPbrPos.yz; sg = fn.x; }\n' +
               '  else if (an.y >= an.z) { uv = vPbrPos.xz; sg = fn.y; }\n' +
               '  else uv = vPbrPos.xy;\n' +
               '  if (sg < 0.0) uv.x = -uv.x;\n' +
               '  vec4 tx = texture(pbrTex, vec3(uv / pbrSize[pbrL], vPbrLayer));\n' +
               '  float lum = pow(tx.r, 2.2);\n' +
               '  vec3 unit = diffuseColor.rgb * (lum / pbrUnit[pbrL]);\n' +
               '  diffuseColor.rgb = pbrJointed[pbrL] > 0.5 ? mix(unit, pbrJcol[pbrL] * (lum / pbrJoint[pbrL]), tx.g) : unit;\n' +
               '}')
      .replace('#include <roughnessmap_fragment>', '#include <roughnessmap_fragment>\n' +
               'if (pbrL >= 0) roughnessFactor = pbrRough[pbrL];');
  }
  var pending = {};

  function loadScript(id, cb) {
    if (window.BLD && window.BLD[id]) { cb(); return; }
    if (pending[id]) { pending[id].push(cb); return; }
    pending[id] = [cb];
    var s = document.createElement('script');
    s.src = MODEL_DIR + id + '.js';
    s.onload = function () { var l = pending[id]; delete pending[id]; l.forEach(function (f) { f(); }); };
    s.onerror = function () { delete pending[id]; console.error('model failed: ' + id); };
    document.head.appendChild(s);
  }

  function b64ToBytes(b64) {
    var bin = atob(b64), n = bin.length, u8 = new Uint8Array(n);
    for (var i = 0; i < n; i++) u8[i] = bin.charCodeAt(i);
    return u8;
  }

  var decoded = {};
  function decode(id) {
    if (decoded[id]) return decoded[id];
    var raw = fflate.gunzipSync(b64ToBytes(window.BLD[id]));
    var buf = raw.buffer, base = raw.byteOffset;
    var mlen = new DataView(buf, base, 4).getUint32(0, true);
    var meta = JSON.parse(new TextDecoder().decode(raw.subarray(4, 4 + mlen)));
    var bin0 = base + 4 + mlen;
    var geoms = meta.meshes.map(function (m) {
      var n = m.n, d = new Int16Array(buf, bin0 + m.p, 3 * n), pos = new Float32Array(3 * n);
      for (var a = 0; a < 3; a++) {
        var acc = 0, o = m.o[a], s = m.s[a] / 65535;
        for (var i = 0; i < n; i++) {
          acc = ((acc + d[a * n + i]) << 16) >> 16;
          pos[3 * i + a] = o + (acc + 32768) * s;
        }
      }
      var zz = new Uint32Array(buf, bin0 + m.i, m.m);
      var idx = n > 65535 ? new Uint32Array(m.m) : new Uint16Array(m.m), acc2 = 0;
      for (var k = 0; k < m.m; k++) {
        var z = zz[k];
        acc2 += (z >>> 1) ^ -(z & 1);
        idx[k] = acc2;
      }
      return {pos: pos, idx: idx};
    });
    decoded[id] = {meta: meta, geoms: geoms};
    delete window.BLD[id];          // the base64 text is no longer needed
    return decoded[id];
  }

  function urdfEuler(rpy) { return new THREE.Euler(rpy[0], rpy[1], rpy[2], 'ZYX'); }

  function BldViewer(el, opts) {
    opts = opts || {};
    this.el = el;
    this.opts = opts;
    this.look = opts.look || 'rgb';
    this.t = 0;
    this.hilite = false;
    var w = el.clientWidth || 800, h = el.clientHeight || 500;
    var r = this.renderer = new THREE.WebGLRenderer({antialias: true, preserveDrawingBuffer: !!opts.preserve});
    r.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
    r.setSize(w, h);
    r.outputEncoding = THREE.sRGBEncoding;
    r.toneMapping = THREE.ACESFilmicToneMapping;
    r.toneMappingExposure = 0.8;
    r.shadowMap.enabled = true;
    r.shadowMap.type = THREE.PCFSoftShadowMap;
    el.appendChild(r.domElement);
    this.textured = !!(PBR && r.capabilities.isWebGL2);
    var me = this;
    if (this.textured) pbrTexture(r, function () { me.pbrReady = true; me.applyLook(); });
    var sc = this.scene = new THREE.Scene();
    sc.background = new THREE.Color(opts.background || '#ffffff');
    var pm = new THREE.PMREMGenerator(r);
    sc.environment = pm.fromScene(new THREE.RoomEnvironment(), 0.04).texture;
    this.cam = new THREE.PerspectiveCamera(30, w / h, 0.1, 5000);
    this.controls = new THREE.OrbitControls(this.cam, r.domElement);
    this.controls.enableDamping = true;
    this.controls.dampingFactor = 0.08;
    this.controls.screenSpacePanning = true;
    this.controls.autoRotateSpeed = 0.8;
    var hemi = new THREE.HemisphereLight(0xffffff, 0x9d968c, 0.35);
    sc.add(hemi);
    var sun = this.sun = new THREE.DirectionalLight(0xfff4e6, 1.15);
    sun.castShadow = true;
    sun.shadow.mapSize.set(2048, 2048);
    sun.shadow.bias = -0.0004;
    sun.shadow.normalBias = 0.02;
    sc.add(sun);
    sc.add(sun.target);
    var ground = this.ground = new THREE.Mesh(new THREE.PlaneGeometry(1, 1),
      new THREE.ShadowMaterial({opacity: 0.18}));
    ground.rotation.x = -Math.PI / 2;
    ground.receiveShadow = true;
    sc.add(ground);
    this.root = null;
    this.mats = {};
    var self = this;
    this.controls.addEventListener('change', function () { self.dirty = true; });
    this.controls.addEventListener('start', function () { self.setAutoRotate(false); });
    this.visible = true;
    if (window.IntersectionObserver) {
      new IntersectionObserver(function (es) { self.visible = es[0].isIntersecting; if (self.visible) self.dirty = true; })
        .observe(el);
    }
    window.addEventListener('resize', function () { self.resize(); });
    this.dirty = true;
    (function loop() {
      requestAnimationFrame(loop);
      if (!self.visible) return;
      var moving = self.controls.autoRotate || self.anim;
      if (self.anim) self.stepAnim();
      self.controls.update();
      if (self.dirty || moving || self.controls.autoRotate) {
        if (self.opts.draw) self.opts.draw();       // a caller that draws several views itself (the agents grid)
        else self.renderer.render(self.scene, self.cam);
        self.dirty = false;
        if (self.opts.onrender) self.opts.onrender();
      }
    })();
  }

  BldViewer.prototype.resize = function () {
    var w = this.el.clientWidth, h = this.el.clientHeight;
    if (!w || !h) return;
    this.renderer.setSize(w, h);
    this.cam.aspect = w / h;
    this.cam.updateProjectionMatrix();
    this.dirty = true;
  };

  // keepView: keep the camera where the visitor left it (the agents section steps through variants of ONE building)
  BldViewer.prototype.load = function (id, cb, keepView) {
    var self = this;
    this.loadingId = id;
    if (this.opts.onloading) this.opts.onloading(id);
    loadScript(id, function () {
      if (self.loadingId !== id) return;
      setTimeout(function () {         // let the spinner paint before the (synchronous) decode
        var d = decode(id);
        self.build(d, keepView);
        if (self.opts.onload) self.opts.onload(d.meta);
        if (cb) cb(d.meta);
      }, 20);
    });
  };

  BldViewer.prototype.material = function (key, porcelain, glass) {
    var m = this.mats[key];
    if (m) return m;
    var o = {color: 0xffffff, vertexColors: true, roughness: 0.62, metalness: 0.0, flatShading: true,
             side: THREE.DoubleSide, envMapIntensity: 0.35};
    if (glass) { o.transparent = true; o.roughness = 0.12; o.depthWrite = false; }   // alpha: the vertex colours
    m = porcelain ? new THREE.MeshPhysicalMaterial(Object.assign(o, {roughness: 0.32, clearcoat: 0.8,
                                                                  clearcoatRoughness: 0.08}))
                  : new THREE.MeshStandardMaterial(o);
    if (key === 'tex') {
      m.onBeforeCompile = pbrShader;
      m.customProgramCacheKey = function () { return 'pbr'; };
    }
    this.mats[key] = m;
    return m;
  };

  BldViewer.prototype.cssColor = function (hex) {
    var c = new THREE.Color(hex);
    return [c.r, c.g, c.b];
  };

  function frameMatrix(xyz, rpy) {
    return new THREE.Matrix4().compose(new THREE.Vector3().fromArray(xyz),
      new THREE.Quaternion().setFromEuler(urdfEuler(rpy)), new THREE.Vector3(1, 1, 1));
  }

  BldViewer.prototype.build = function (d, keepView) {
    if (this.root) {
      this.scene.remove(this.root);
      (this.batches || []).forEach(function (b) { b.mesh.geometry.dispose(); });
    }
    for (var k in this.mats) this.mats[k].dispose();
    this.mats = {};
    var m = this.makeModel(d);
    this.meta = m.meta;
    this.joints = m.joints;
    this.parts = m.parts;
    this.classCounts = m.classCounts;
    this.batches = m.batches;
    this.meshes = [];                          // (per-part meshes are gone; see this.parts / this.classCounts)
    this.scene.add(m.root);
    this.root = m.root;
    this.applyLook();
    this.setArticulation(this.t);
    this.frame(keepView);
  };

  // One model's scene graph (root group, baked batches, joints at rest), not yet in the scene. build() shows one;
  // the agents section's strip keeps several (addModel / removeModel).
  BldViewer.prototype.makeModel = function (d) {
    var meta = d.meta, L = meta.links.length, self = this;
    var out = {meta: meta, joints: [], parts: [], classCounts: {}};
    // the kinematic tree at rest: each link's pose in the URDF root frame
    var jointOf = new Array(L).fill(null), kids = meta.links.map(function () { return []; });
    meta.joints.forEach(function (j) { jointOf[j.c] = j; kids[j.p].push(j.c); });
    var MOVING = {revolute: 1, prismatic: 1, continuous: 1};
    var moving = new Array(L).fill(false), W = new Array(L), order = [];
    var queue = [];
    for (var i = 0; i < L; i++) if (!jointOf[i]) { W[i] = new THREE.Matrix4(); queue.push(i); }
    while (queue.length) {
      var li = queue.shift();
      order.push(li);
      kids[li].forEach(function (c) {
        var j = jointOf[c];
        W[c] = W[li].clone().multiply(frameMatrix(j.xyz, j.rpy));
        moving[c] = moving[li] || !!MOVING[j.t];
        queue.push(c);
      });
    }
    // bones: 0 = everything static; one per moving link, parented to the bone of its nearest moving ancestor
    var root = new THREE.Group();
    root.rotation.x = -Math.PI / 2;          // URDF z-up -> three.js y-up
    var rootBone = new THREE.Bone();
    root.add(rootBone);
    var bones = [rootBone], boneW = [new THREE.Matrix4()], boneOf = new Int32Array(L);
    order.forEach(function (li) {
      if (!moving[li]) return;
      var j = jointOf[li], pb = boneOf[j.p];
      var bone = new THREE.Bone();
      bone.matrixAutoUpdate = false;
      var A = boneW[pb].clone().invert().multiply(W[li]);      // rest pose relative to the parent bone
      bone.matrix.copy(A);
      bones[pb].add(bone);
      boneOf[li] = bones.length;
      bones.push(bone);
      boneW.push(W[li]);
      if (MOVING[j.t]) {
        var lo = j.lo, hi = j.hi, target;
        if (j.t === 'continuous') { lo = 0; hi = Math.PI / 2; }
        if (lo <= 0 && hi >= 0) target = Math.abs(hi) >= Math.abs(lo) ? hi : lo; else target = hi;
        out.joints.push({j: j, bone: bone, A: A, axis: new THREE.Vector3().fromArray(j.ax).normalize(),
                          lo: lo, hi: hi, target: target, base: (lo <= 0 && hi >= 0) ? 0 : lo});
      }
    });
    // batches: count, then bake every visual at rest into one opaque and one glass buffer
    var isGlass = meta.materials.map(function (m) { return m[1][3] !== undefined && m[1][3] < 0.98; });
    var cnt = [{v: 0, i: 0}, {v: 0, i: 0}];
    meta.links.forEach(function (l) {
      l.v.forEach(function (v) {
        var g = d.geoms[v[0]], b = v[1] >= 0 && isGlass[v[1]] ? 1 : 0;
        cnt[b].v += g.pos.length / 3; cnt[b].i += g.idx.length;
      });
    });
    var B = cnt.map(function (c, k) {          // the glass batch has RGBA colours (each pane its own alpha)
      return {pos: new Float32Array(3 * c.v), idx: new Uint32Array(c.i), si: new Uint16Array(4 * c.v),
              sw: new Uint8Array(4 * c.v), col: new Float32Array((k ? 4 : 3) * c.v), ranges: [], nv: 0, ni: 0,
              pbr: k ? null : new Float32Array(2 * c.v)};
    });
    var M = new THREE.Matrix4(), e = M.elements;
    var layerOf = (window.PBR_MAT || {})[meta.id] || [];      // material -> texture layer (-1: plain colour)
    meta.links.forEach(function (l, li) {
      l.v.forEach(function (v) {
        var g = d.geoms[v[0]], b = B[v[1] >= 0 && isGlass[v[1]] ? 1 : 0], n = g.pos.length / 3;
        M.multiplyMatrices(W[li], frameMatrix([v[3], v[4], v[5]], [v[6], v[7], v[8]]));
        var p = g.pos, o = b.nv;
        for (var q = 0; q < n; q++) {
          var x = p[3 * q], y = p[3 * q + 1], z = p[3 * q + 2], t = 3 * (o + q);
          b.pos[t] = e[0] * x + e[4] * y + e[8] * z + e[12];
          b.pos[t + 1] = e[1] * x + e[5] * y + e[9] * z + e[13];
          b.pos[t + 2] = e[2] * x + e[6] * y + e[10] * z + e[14];
          b.si[4 * (o + q)] = boneOf[li];
          b.sw[4 * (o + q)] = 255;
        }
        if (b.pbr) {                           // the part's yaw: its texture is projected in its own frame
          var lay = v[1] >= 0 && layerOf[v[1]] !== undefined ? layerOf[v[1]] : -1, yaw = Math.atan2(e[1], e[0]);
          for (var u = 0; u < n; u++) { b.pbr[2 * (o + u)] = lay; b.pbr[2 * (o + u) + 1] = yaw; }
        }
        for (var r = 0; r < g.idx.length; r++) b.idx[b.ni + r] = g.idx[r] + o;
        b.ranges.push([o, n, v[1], v[2], li, moving[li] ? 1 : 0]);
        b.nv += n; b.ni += g.idx.length;
        out.parts.push({cls: v[2], x: e[12], y: e[13], z: e[14]});
        out.classCounts[v[2]] = (out.classCounts[v[2]] || 0) + 1;
      });
    });
    var skeleton = new THREE.Skeleton(bones.map(function (x) { return x; }));
    root.updateMatrixWorld(true);
    skeleton.calculateInverses();
    out.batches = B.filter(function (b) { return b.nv > 0; }).map(function (b, k) {
      var geo = new THREE.BufferGeometry();
      geo.setAttribute('position', new THREE.BufferAttribute(b.pos, 3));
      geo.setAttribute('skinIndex', new THREE.Uint16BufferAttribute(b.si, 4));
      geo.setAttribute('skinWeight', new THREE.BufferAttribute(b.sw, 4, true));
      geo.setAttribute('color', new THREE.BufferAttribute(b.col, b === B[1] ? 4 : 3));
      if (b.pbr) geo.setAttribute('pbr', new THREE.BufferAttribute(b.pbr, 2));
      geo.setIndex(new THREE.BufferAttribute(b.idx, 1));
      geo.computeBoundingBox();
      geo.computeBoundingSphere();
      var mesh = new THREE.SkinnedMesh(geo, self.material('rgb'));
      mesh.frustumCulled = false;
      mesh.castShadow = true;
      mesh.receiveShadow = true;
      root.add(mesh);
      mesh.updateMatrixWorld(true);              // bind with the root's rotation as the bind matrix
      mesh.bind(skeleton);
      return {mesh: mesh, ranges: b.ranges, glass: b === B[1]};
    });
    out.root = root;
    return out;
  };

  // Strip mode: extra models beside (or instead of) the main one, each with its own look applied.
  BldViewer.prototype.addModel = function (m) {
    (this.extra = this.extra || []).push(m);
    this.scene.add(m.root);
    this.applyLookModel(m.meta, m.batches);
    this.dirty = true;
  };
  BldViewer.prototype.removeModel = function (m) {
    this.scene.remove(m.root);
    (m.batches || []).forEach(function (b) { b.mesh.geometry.dispose(); });
    this.extra = (this.extra || []).filter(function (x) { return x !== m; });
    this.dirty = true;
  };
  // Load + decode a model script without showing it (strip mode).
  BldViewer.prototype.fetchModel = function (id, cb) {
    loadScript(id, function () { setTimeout(function () { cb(decode(id)); }, 0); });
  };

  BldViewer.prototype.applyLook = function () {
    var self = this;
    if (this.meta) this.applyLookModel(this.meta, this.batches);
    (this.extra || []).forEach(function (m) { self.applyLookModel(m.meta, m.batches); });
    this.dirty = true;
  };

  BldViewer.prototype.applyLookModel = function (meta, batches) {
    var self = this, look = this.look;
    if (!meta) return;
    var porc = look === 'geometry';
    var sem = meta.classes.map(function (c) { return self.cssColor(c[1]); });
    var see = look === 'rgb';                  // glass is see-through in the RGB look only
    (batches || []).forEach(function (b) {
      var col = b.mesh.geometry.attributes.color, a = col.array, w = col.itemSize;
      b.ranges.forEach(function (r) {
        var c, al = 1;
        if (self.hilite && r[5]) c = HILITE;
        else if (porc) c = PORCELAIN;
        else if (look === 'semantic') c = sem[r[3]];
        else if (look === 'instance') c = meta.links[r[4]].c;
        else {
          c = r[2] >= 0 ? meta.materials[r[2]][1] : [0.7, 0.7, 0.7];
          if (c.length > 3) al = Math.max(0.35, c[3]);
        }
        for (var q = r[0], end = r[0] + r[1]; q < end; q++) {
          a[w * q] = c[0]; a[w * q + 1] = c[1]; a[w * q + 2] = c[2];
          if (w === 4) a[w * q + 3] = al;
        }
      });
      col.needsUpdate = true;
      var tex = see && !b.glass && !self.hilite && self.pbrReady;
      b.mesh.material = porc ? self.material('porc', true, false)
                             : self.material(tex ? 'tex' : b.glass && see ? 'std_glass' : 'std', false, b.glass && see);
    });
    this.dirty = true;
  };

  BldViewer.prototype.setLook = function (look) { this.look = look; this.applyLook(); };
  BldViewer.prototype.setHighlight = function (on) { this.hilite = !!on; this.applyLook(); };
  BldViewer.prototype.setAutoRotate = function (on) {
    this.controls.autoRotate = !!on;
    if (this.opts.onautorotate) this.opts.onautorotate(!!on);
  };

  var _m = new THREE.Matrix4(), _q = new THREE.Quaternion();
  BldViewer.prototype.setArticulation = function (t) {
    this.t = t;
    (this.joints || []).forEach(function (jj) {
      var q = jj.base + t * (jj.target - jj.base);
      if (jj.j.t === 'prismatic') _m.makeTranslation(jj.axis.x * q, jj.axis.y * q, jj.axis.z * q);
      else _m.makeRotationFromQuaternion(_q.setFromAxisAngle(jj.axis, q));
      jj.bone.matrix.multiplyMatrices(jj.A, _m);
      jj.bone.matrixWorldNeedsUpdate = true;
    });
    this.dirty = true;
  };

  BldViewer.prototype.playArticulation = function (on) {
    this.anim = on ? {t0: performance.now()} : null;
  };
  BldViewer.prototype.stepAnim = function () {
    var s = (performance.now() - this.anim.t0) / 1000;
    var t = 0.5 - 0.5 * Math.cos(s * Math.PI / 2.2);       // 4.4 s open/close cycle
    this.setArticulation(t);
    if (this.opts.ontick) this.opts.ontick(t);
  };

  // The entrance side: the mean direction (plan) of door / storefront parts from the centre, else windows.
  BldViewer.prototype.frontAzimuth = function (c) {
    var names = this.meta.classes.map(function (x) { return x[0]; });
    var want = [['door', 'storefront', 'awning'], ['window', 'window_trim', 'curtain_wall']];
    for (var k = 0; k < want.length; k++) {
      var ids = want[k].map(function (n) { return names.indexOf(n); });
      var sx = 0, sz = 0, n = 0;
      for (var i = 0; i < this.parts.length; i++) {
        var p = this.parts[i];
        if (ids.indexOf(p.cls) < 0) continue;
        var dx = p.x - c.x, dz = -p.y - c.z, l = Math.hypot(dx, dz) || 1;     // URDF (x, y, z) -> three (x, z, -y)
        sx += dx / l; sz += dz / l; n++;
      }
      if (n >= 3 && Math.hypot(sx, sz) > 0.15 * n) return Math.atan2(sx, sz);
    }
    return 35 * Math.PI / 180;
  };

  BldViewer.prototype.frame = function (keepCam) {
    if (!this.root) return;
    keepCam = keepCam && this.home;
    this.setArticulation(0);
    this.root.updateMatrixWorld(true);
    var box = new THREE.Box3().setFromObject(this.root);
    var size = box.getSize(new THREE.Vector3()), c = box.getCenter(new THREE.Vector3());
    var rad = 0.5 * size.length();
    var az = keepCam ? this.homeAz : this.opts.az !== undefined && this.opts.az !== null && !this.opts.autoFront ?
      this.opts.az * Math.PI / 180 : this.frontAzimuth(c) + (this.opts.azOffset || 32) * Math.PI / 180;
    var el = (this.opts.el !== undefined ? this.opts.el : 18) * Math.PI / 180;
    var dir = new THREE.Vector3(Math.cos(el) * Math.sin(az), Math.sin(el), Math.cos(el) * Math.cos(az));
    // fit: move along dir until all 8 box corners sit inside the frame with a margin
    var corners = [];
    for (var i = 0; i < 8; i++) corners.push(new THREE.Vector3(i & 1 ? box.max.x : box.min.x,
      i & 2 ? box.max.y : box.min.y, i & 4 ? box.max.z : box.min.z));
    var dist = rad / Math.sin(this.cam.fov * Math.PI / 360), margin = this.opts.margin || 0.86;
    this.cam.near = Math.max(0.05, rad / 400);
    this.cam.far = rad * 60;
    for (var it = 0; it < 6 && !keepCam; it++) {
      this.cam.position.copy(c).addScaledVector(dir, dist);
      this.cam.lookAt(c);
      this.cam.updateMatrixWorld(true);
      this.cam.updateProjectionMatrix();
      var mx = 0;
      for (var j = 0; j < 8; j++) {
        var q = corners[j].clone().project(this.cam);
        mx = Math.max(mx, Math.abs(q.x), Math.abs(q.y));
      }
      dist *= 0.35 + 0.65 * (mx / margin);
    }
    if (!keepCam) {
      this.cam.position.copy(c).addScaledVector(dir, dist);
      this.controls.target.copy(c);
      this.controls.maxDistance = dist * 4;
      this.controls.minDistance = rad * 0.02;
      this.home = {pos: this.cam.position.clone(), tgt: c.clone()};
      this.homeAz = az;
    } else {
      this.cam.updateProjectionMatrix();
      this.controls.maxDistance = Math.max(this.controls.maxDistance, dist * 4);
    }
    var g = this.ground;
    g.position.set(c.x, box.min.y - 0.02, c.z);
    g.scale.set(rad * 8, rad * 8, 1);
    var s = this.sun, sa = az - 0.9;
    s.position.set(c.x + rad * 2.2 * Math.sin(sa), c.y + rad * 2.0, c.z + rad * 2.2 * Math.cos(sa));
    s.target.position.copy(c);
    var sc = s.shadow.camera;
    sc.left = sc.bottom = -rad * 1.3; sc.right = sc.top = rad * 1.3;
    sc.near = rad * 0.2; sc.far = rad * 6;
    sc.updateProjectionMatrix();
    this.setArticulation(this.t);
    this.controls.update();
    this.dirty = true;
  };

  BldViewer.prototype.resetView = function () {
    if (!this.home) return;
    this.cam.position.copy(this.home.pos);
    this.controls.target.copy(this.home.tgt);
    this.controls.update();
    this.dirty = true;
  };

  window.BldViewer = BldViewer;
})();
