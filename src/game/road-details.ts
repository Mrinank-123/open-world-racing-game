import type { City } from "./city";
import { MeshData, planeGeo } from "./geo";
import type { Edge } from "./roads";

const WHITE = 0xe9e9df;
const YELLOW = 0xd6a62f;

function nearNode(city: City, x: number, z: number, radius: number) {
  return city.net.nodes.some((node) => Math.hypot(node.x - x, node.z - z) < radius);
}

/** Match the lift used by the non-core road ribbon in districts.ts. */
function roadY(edge: Edge, y: number) {
  return y + (edge.core ? 0.008 : 0.045 + (edge.id % 3) * 0.004 + 0.008);
}

/** A degree-two node on a continuous road is not a junction. */
function isThroughNode(city: City, nodeIndex: number) {
  const node = city.net.nodes[nodeIndex];
  if (node.edges.length !== 2) return false;
  const headings = node.edges.map((edgeId) => {
    const edge = city.net.edges[edgeId];
    const trim = Math.min(9, edge.len * 0.5);
    const p = city.net.at(edge, edge.a === nodeIndex ? trim : edge.len - trim);
    return Math.atan2(p.x - node.x, p.z - node.z);
  });
  const delta = Math.atan2(Math.sin(headings[0] - headings[1]), Math.cos(headings[0] - headings[1]));
  return Math.abs(Math.abs(delta) - Math.PI) < 0.35;
}

function arrowGeometry() {
  const m = new MeshData();
  const uv: [number, number] = [0, 0];
  m.quad([-0.16, 0, 0.85], [0.16, 0, 0.85], [0.16, 0, -2.1], [-0.16, 0, -2.1], uv, uv, uv, uv);
  m.tri([0.68, 0, 0.58], [-0.68, 0, 0.58], [0, 0, 1.85], uv, uv, uv);
  return m.build();
}

function intersectionMarkings(city: City) {
  const b = city.batch;
  let arrowIndex = 0;
  for (let nodeIndex = 0; nodeIndex < city.net.nodes.length; nodeIndex++) {
    const node = city.net.nodes[nodeIndex];
    if (node.edges.length < 2 || isThroughNode(city, nodeIndex)) continue;
    for (const edgeId of node.edges) {
      const edge = city.net.edges[edgeId];
      // Downtown already has crosswalks in its road texture. Only dress actual
      // non-core junctions, and leave bridges and mountain/track roads alone.
      if (edge.core || edge.kind === "track" || edge.kind === "mountain" || edge.kind === "bridge" || edge.len < 30) continue;
      const fromStart = edge.a === nodeIndex;
      const approach = Math.min(14, edge.len * 0.28);
      const p = city.net.at(edge, fromStart ? approach : edge.len - approach);
      const y = roadY(edge, p.y);
      // The bars are parallel to traffic and repeat across the carriageway.
      for (let k = -3; k <= 3; k++) {
        const lateral = k * 1.8;
        const x = p.x + Math.cos(p.yaw) * lateral, z = p.z - Math.sin(p.yaw) * lateral;
        b.add("road-paint", planeGeo(0.72, 3.25, 1), x, y, z, p.yaw, WHITE);
      }
      // The stop line is before the crossing in the direction of travel.
      const stopDistance = Math.min(edge.len - approach - 2, approach + 6);
      if (stopDistance > approach + 1) {
        const q = city.net.at(edge, fromStart ? stopDistance : edge.len - stopDistance);
        b.add("road-paint", planeGeo(edge.half * 1.72, 0.34, 1), q.x, roadY(edge, q.y) + 0.002, q.z, q.yaw, WHITE);
      }
      if ((nodeIndex + edgeId) % 3 === 0 && edge.len > 45) {
        const arrowDistance = Math.min(edge.len - approach - 4, approach + 14);
        if (arrowDistance > approach + 2) {
          const a = city.net.at(edge, fromStart ? arrowDistance : edge.len - arrowDistance);
          const yaw = fromStart ? a.yaw + Math.PI : a.yaw;
          b.add("road-paint", arrowGeometry(), a.x, roadY(edge, a.y) + 0.004, a.z, yaw, arrowIndex++ % 4 === 0 ? YELLOW : WHITE);
        }
      }
    }
  }
}

function sidewalkDetails(city: City) {
  const b = city.batch;
  for (const edge of city.net.edges) {
    if (edge.kind === "track" || edge.kind === "mountain" || edge.kind === "bridge" || edge.len < 36) continue;
    const step = edge.core ? 8 : 10;
    for (let s = 8; s < edge.len - 8; s += step) {
      const p = city.net.at(edge, s);
      if (nearNode(city, p.x, p.z, edge.half + 4)) continue;
      for (const side of [-1, 1]) {
        const lateral = side * (edge.half + 0.82);
        const x = p.x + Math.cos(p.yaw) * lateral, z = p.z - Math.sin(p.yaw) * lateral;
        if (city.net.under(x, z, 0.2)) continue;
        // Tactile paving sits on the curb, not floating over the roadway.
        b.add("road-paint", planeGeo(0.34, step * 0.72, 1), x, p.y + (edge.core ? 0.225 : 0.215), z, p.yaw, 0xb79a52);
      }
    }
  }
}

/** Visual-only road and pavement dressing, batched with the existing city. */
export function addRoadDetails(city: City) {
  intersectionMarkings(city);
  sidewalkDetails(city);
}
