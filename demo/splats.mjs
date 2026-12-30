import * as THREE from 'three';

const RECORD_BYTES = 32;
const BIN_COUNT = 65536;
const BIN_MAX = BIN_COUNT - 1;
const SIGMA = 3.0;

const VERTEX_SHADER = /* glsl */ `
in vec3 aCenter;
in vec3 aScale;
in vec4 aColor;
in vec4 aQuat;

uniform vec2 uViewport;
uniform float uNear;

out vec4 vColor;
out vec2 vLocal;

const float SIGMA = 3.0;
const float LOWPASS = 0.3;

// Rotate v by quaternion q in xyzw order.
vec3 rotateQuat(vec4 q, vec3 v) {
  vec3 t = 2.0 * cross(q.xyz, v);
  return v + q.w * t + cross(q.xyz, t);
}

void main() {
  // Bytes are stored w,x,y,z encoded as round(q * 127 + 128).
  vec4 qbytes = (aQuat - 128.0) / 127.0;
  vec4 q = vec4(qbytes.y, qbytes.z, qbytes.w, qbytes.x);
  float qLengthSq = dot(q, q);
  q = qLengthSq > 1e-10 ? q * inversesqrt(qLengthSq) : vec4(0.0, 0.0, 0.0, 1.0);

  vec3 viewPos = (viewMatrix * vec4(aCenter, 1.0)).xyz;
  float viewDepth = -viewPos.z;
  vec4 clipCenter = projectionMatrix * vec4(viewPos, 1.0);

  // Discard instances whose center is at or behind the near plane by emitting
  // a degenerate clip-space vertex.
  if (viewDepth <= max(uNear, 0.24) || any(greaterThan(abs(clipCenter.xy), vec2(1.3 * viewDepth)))) {
    vColor = vec4(0.0);
    vLocal = vec2(0.0);
    gl_Position = vec4(2.0, 2.0, 2.0, 1.0);
    return;
  }

  // World -> view rotated splat axes: B = viewRot * R(q) * diag(scales).
  mat3 viewRot = mat3(viewMatrix);
  vec3 b0 = viewRot * rotateQuat(q, vec3(aScale.x, 0.0, 0.0));
  vec3 b1 = viewRot * rotateQuat(q, vec3(0.0, aScale.y, 0.0));
  vec3 b2 = viewRot * rotateQuat(q, vec3(0.0, 0.0, aScale.z));

  // Jacobian of the perspective projection in drawing-buffer pixels (y up).
  float fx = projectionMatrix[0][0] * uViewport.x * 0.5;
  float fy = projectionMatrix[1][1] * uViewport.y * 0.5;
  float invDepth = 1.0 / viewDepth;
  float jx = fx * invDepth;
  float jy = fy * invDepth;
  float jxz = fx * viewPos.x * invDepth * invDepth;
  float jyz = fy * viewPos.y * invDepth * invDepth;

  // C2D = J * (B * B^T) * J^T, accumulated from the three projected axes.
  float u0 = jx * b0.x + jxz * b0.z;
  float v0 = jy * b0.y + jyz * b0.z;
  float u1 = jx * b1.x + jxz * b1.z;
  float v1 = jy * b1.y + jyz * b1.z;
  float u2 = jx * b2.x + jxz * b2.z;
  float v2 = jy * b2.y + jyz * b2.z;

  float covXX = u0 * u0 + u1 * u1 + u2 * u2 + LOWPASS;
  float covXY = u0 * v0 + u1 * v1 + u2 * v2;
  float covYY = v0 * v0 + v1 * v1 + v2 * v2 + LOWPASS;

  // Symmetric 2x2 eigendecomposition. Eigenvectors are in pixel space, which
  // is aligned with NDC axes, so they give a screen-aligned elliptical quad.
  float mid = 0.5 * (covXX + covYY);
  float halfDiff = 0.5 * (covXX - covYY);
  float disc = sqrt(max(halfDiff * halfDiff + covXY * covXY, 0.0));
  float lambdaMajor = max(mid + disc, LOWPASS);
  float lambdaMinor = max(mid - disc, LOWPASS);

  vec2 majorDir;
  if (covXY != 0.0) {
    majorDir = vec2(covXY, lambdaMajor - covXX);
  } else {
    majorDir = covXX >= covYY ? vec2(1.0, 0.0) : vec2(0.0, 1.0);
  }
  float dirLength = length(majorDir);
  majorDir = dirLength > 1e-8 ? majorDir / dirLength : vec2(1.0, 0.0);
  vec2 minorDir = vec2(-majorDir.y, majorDir.x);

  vec2 corner = position.xy;
  vec2 pixelOffset =
    majorDir * (SIGMA * sqrt(lambdaMajor)) * corner.x +
    minorDir * (SIGMA * sqrt(lambdaMinor)) * corner.y;
  vec2 ndcOffset = pixelOffset * (2.0 / uViewport);

  gl_Position = vec4(clipCenter.xy + ndcOffset * clipCenter.w, clipCenter.z, clipCenter.w);
  vColor = aColor;
  vLocal = corner * SIGMA;
}
`;

const FRAGMENT_SHADER = /* glsl */ `
in vec4 vColor;
in vec2 vLocal;

layout(location = 0) out vec4 fragColor;

void main() {
  float alpha = vColor.a * exp(-0.5 * dot(vLocal, vLocal));
  if (alpha < (1.0 / 255.0)) discard;
  fragColor = vec4(vColor.rgb, alpha);
}
`;

/**
 * Build a drawable cloud of anisotropic 3D Gaussians from tightly packed
 * records (32 bytes each):
 *   float32 center.xyz, float32 scale.xyz, uint8 rgba[4], uint8 quatWxyz[4].
 *
 * Centers are world-space and the mesh is intended to stay at the world origin.
 * Call `mesh.userData.sort(camera)` before rendering a new camera orientation.
 *
 * @param {ArrayBuffer} buffer
 * @returns {THREE.Mesh}
 */
export function createSplats(buffer) {
  if (!(buffer instanceof ArrayBuffer)) {
    throw new TypeError('createSplats: buffer must be an ArrayBuffer');
  }
  if (buffer.byteLength % RECORD_BYTES !== 0) {
    throw new RangeError('createSplats: buffer.byteLength must be a multiple of 32');
  }

  const count = buffer.byteLength / RECORD_BYTES;
  const floats = new Float32Array(buffer);
  const bytes = new Uint8Array(buffer);

  // Immutable source data (retained for sorting) and the GPU-resident order.
  const centers = new Float32Array(count * 3);
  const scales = new Float32Array(count * 3);
  const colors = new Uint8Array(count * 4);
  const quats = new Uint8Array(count * 4);

  let minX = Infinity;
  let minY = Infinity;
  let minZ = Infinity;
  let maxX = -Infinity;
  let maxY = -Infinity;
  let maxZ = -Infinity;
  let maxAbsScale = 0;

  for (let i = 0; i < count; i++) {
    const i3 = i * 3;
    const f = i * 8;
    const b = i * 32;
    const i4 = i * 4;

    const x = floats[f];
    const y = floats[f + 1];
    const z = floats[f + 2];
    const sx = floats[f + 3];
    const sy = floats[f + 4];
    const sz = floats[f + 5];

    centers[i3] = x;
    centers[i3 + 1] = y;
    centers[i3 + 2] = z;
    scales[i3] = sx;
    scales[i3 + 1] = sy;
    scales[i3 + 2] = sz;

    colors[i4] = bytes[b + 24];
    colors[i4 + 1] = bytes[b + 25];
    colors[i4 + 2] = bytes[b + 26];
    colors[i4 + 3] = bytes[b + 27];
    quats[i4] = bytes[b + 28];
    quats[i4 + 1] = bytes[b + 29];
    quats[i4 + 2] = bytes[b + 30];
    quats[i4 + 3] = bytes[b + 31];

    if (x < minX) minX = x;
    if (y < minY) minY = y;
    if (z < minZ) minZ = z;
    if (x > maxX) maxX = x;
    if (y > maxY) maxY = y;
    if (z > maxZ) maxZ = z;

    const absScale = Math.max(Math.abs(sx), Math.abs(sy), Math.abs(sz));
    if (absScale > maxAbsScale) maxAbsScale = absScale;
  }

  const centerX = count > 0 ? 0.5 * (minX + maxX) : 0;
  const centerY = count > 0 ? 0.5 * (minY + maxY) : 0;
  const centerZ = count > 0 ? 0.5 * (minZ + maxZ) : 0;
  const halfX = count > 0 ? 0.5 * (maxX - minX) : 0;
  const halfY = count > 0 ? 0.5 * (maxY - minY) : 0;
  const halfZ = count > 0 ? 0.5 * (maxZ - minZ) : 0;

  const gpuCenters = centers.slice();
  const gpuScales = scales.slice();
  const gpuColors = colors.slice();
  const gpuQuats = quats.slice();

  // One instanced quad. The shader expands and orients it in screen space.
  const geometry = new THREE.InstancedBufferGeometry();
  geometry.setAttribute(
    'position',
    new THREE.BufferAttribute(
      new Float32Array([-1, -1, 0, 1, -1, 0, 1, 1, 0, -1, 1, 0]),
      3
    )
  );
  geometry.setIndex(
    new THREE.BufferAttribute(new Uint16Array([0, 1, 2, 0, 2, 3]), 1)
  );

  const centerAttribute = new THREE.InstancedBufferAttribute(gpuCenters, 3);
  const scaleAttribute = new THREE.InstancedBufferAttribute(gpuScales, 3);
  const colorAttribute = new THREE.InstancedBufferAttribute(gpuColors, 4, true);
  const quatAttribute = new THREE.InstancedBufferAttribute(gpuQuats, 4, false);

  centerAttribute.setUsage(THREE.DynamicDrawUsage);
  scaleAttribute.setUsage(THREE.DynamicDrawUsage);
  colorAttribute.setUsage(THREE.DynamicDrawUsage);
  quatAttribute.setUsage(THREE.DynamicDrawUsage);

  geometry.setAttribute('aCenter', centerAttribute);
  geometry.setAttribute('aScale', scaleAttribute);
  geometry.setAttribute('aColor', colorAttribute);
  geometry.setAttribute('aQuat', quatAttribute);
  geometry.instanceCount = count;

  // A conservative bounding sphere (culling is disabled below, but three uses
  // the center for transparent-object ordering).
  const radius = Math.hypot(halfX, halfY, halfZ) + maxAbsScale * SIGMA;
  geometry.boundingSphere = new THREE.Sphere(
    new THREE.Vector3(centerX, centerY, centerZ),
    Number.isFinite(radius) ? radius : 0
  );

  const uniforms = {
    uViewport: { value: new THREE.Vector2(1, 1) },
    uNear: { value: 0.1 }
  };

  const material = new THREE.ShaderMaterial({
    name: 'GaussianSplatMaterial',
    glslVersion: THREE.GLSL3,
    vertexShader: VERTEX_SHADER,
    fragmentShader: FRAGMENT_SHADER,
    uniforms,
    transparent: true,
    blending: THREE.NormalBlending,
    depthTest: true,
    depthWrite: false,
    side: THREE.DoubleSide,
    forceSinglePass: true,
    toneMapped: false,
    fog: false
  });

  const mesh = new THREE.Mesh(geometry, material);
  mesh.name = 'GaussianSplats';
  // Positions are emitted in clip space, so the base quad's bounds are not the
  // bounds of the splats themselves.
  mesh.frustumCulled = false;

  const dir = new THREE.Vector3();
  const keys = new Uint16Array(count);
  const counts = new Uint32Array(BIN_COUNT);

  let hasSorted = false;
  let lastDirX = 0;
  let lastDirY = 0;
  let lastDirZ = 0;

  function applyCameraNear(camera) {
    if (camera !== null && camera !== undefined) {
      const near = Number(camera.near);
      if (Number.isFinite(near)) uniforms.uNear.value = Math.max(near, 1e-6);
    }
  }

  /**
   * Back-to-front counting sort along the camera's forward world direction.
   * Only rotation matters: a translation of the camera leaves the order
   * unchanged and is intentionally not part of the key.
   *
   * @param {THREE.Camera} camera
   * @returns {THREE.Mesh}
   */
  function sort(camera) {
    if (camera === null || camera === undefined || typeof camera.getWorldDirection !== 'function') {
      throw new TypeError('splats.userData.sort: expected a camera with getWorldDirection()');
    }

    applyCameraNear(camera);
    if (count < 2) return mesh;

    camera.getWorldDirection(dir);
    const dx = dir.x;
    const dy = dir.y;
    const dz = dir.z;

    if (!Number.isFinite(dx) || !Number.isFinite(dy) || !Number.isFinite(dz)) return mesh;
    if (dx === 0 && dy === 0 && dz === 0) return mesh;

    // The same viewing direction always produces the same ordering.
    if (hasSorted && dx*lastDirX+dy*lastDirY+dz*lastDirZ > .99994) {
      return mesh;
    }

    hasSorted = true;
    lastDirX = dx;
    lastDirY = dy;
    lastDirZ = dz;

    // Conservative projection range of the center AABB onto the forward axis.
    const mid = centerX * dx + centerY * dy + centerZ * dz;
    const halfRange = Math.abs(dx) * halfX + Math.abs(dy) * halfY + Math.abs(dz) * halfZ;
    if (!(halfRange > 1e-20)) return mesh;

    const scale = BIN_MAX / (2.0 * halfRange);
    const bias = (halfRange - mid) * scale;
    const sx = dx * scale;
    const sy = dy * scale;
    const sz = dz * scale;

    counts.fill(0);

    // Counting-sort keys: larger depth along the forward axis = farther.
    for (let i = 0, i3 = 0; i < count; i++, i3 += 3) {
      let b = (centers[i3] * sx + centers[i3 + 1] * sy + centers[i3 + 2] * sz + bias) | 0;
      if (b < 0) b = 0;
      else if (b > BIN_MAX) b = BIN_MAX;
      keys[i] = b;
      counts[b]++;
    }

    // Descending prefix: the farthest bucket is written first.
    let total = 0;
    for (let b = BIN_MAX; b >= 0; b--) {
      const n = counts[b];
      counts[b] = total;
      total += n;
    }

    // One scatter pass writes the reordered GPU attributes directly.
    for (let i = 0, i3 = 0, i4 = 0; i < count; i++, i3 += 3, i4 += 4) {
      const dst = counts[keys[i]]++;
      const d3 = dst * 3;
      const d4 = dst * 4;

      gpuCenters[d3] = centers[i3];
      gpuCenters[d3 + 1] = centers[i3 + 1];
      gpuCenters[d3 + 2] = centers[i3 + 2];

      gpuScales[d3] = scales[i3];
      gpuScales[d3 + 1] = scales[i3 + 1];
      gpuScales[d3 + 2] = scales[i3 + 2];

      gpuColors[d4] = colors[i4];
      gpuColors[d4 + 1] = colors[i4 + 1];
      gpuColors[d4 + 2] = colors[i4 + 2];
      gpuColors[d4 + 3] = colors[i4 + 3];

      gpuQuats[d4] = quats[i4];
      gpuQuats[d4 + 1] = quats[i4 + 1];
      gpuQuats[d4 + 2] = quats[i4 + 2];
      gpuQuats[d4 + 3] = quats[i4 + 3];
    }

    centerAttribute.needsUpdate = true;
    scaleAttribute.needsUpdate = true;
    colorAttribute.needsUpdate = true;
    quatAttribute.needsUpdate = true;

    return mesh;
  }

  mesh.userData.sort = sort;

  const viewport4 = new THREE.Vector4();
  const drawingSize = new THREE.Vector2();

  function updateViewport(renderer) {
    if (renderer && typeof renderer.getCurrentViewport === 'function') {
      renderer.getCurrentViewport(viewport4);
      if (viewport4.z > 0 && viewport4.w > 0) {
        uniforms.uViewport.value.set(viewport4.z, viewport4.w);
        return;
      }
    }
    if (renderer && typeof renderer.getDrawingBufferSize === 'function') {
      renderer.getDrawingBufferSize(drawingSize);
      if (drawingSize.x > 0 && drawingSize.y > 0) {
        uniforms.uViewport.value.set(drawingSize.x, drawingSize.y);
      }
    }
  }

  mesh.onBeforeRender = function onBeforeRender(renderer, scene, camera) {
    updateViewport(renderer); material.uniformsNeedUpdate=true;
    applyCameraNear(camera);
  };

  return mesh;
}



