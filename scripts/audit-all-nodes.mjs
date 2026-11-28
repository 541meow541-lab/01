import fs from "node:fs";
import path from "node:path";

const root = process.cwd();
const centralSnap = JSON.parse(fs.readFileSync(path.join(root, "src/data/gov-org-snapshot.json"), "utf8"));
const localSnap = JSON.parse(fs.readFileSync(path.join(root, "src/data/local-gov-snapshot.json"), "utf8"));
const allNodes = [...centralSnap.nodes, ...localSnap.nodes];

function getImageDimensions(filePath) {
  const buf = fs.readFileSync(filePath);
  if (buf.length < 24) return null;
  // PNG
  if (buf[0] === 0x89 && buf[1] === 0x50 && buf[2] === 0x4e && buf[3] === 0x47) {
    return { width: buf.readUInt32BE(16), height: buf.readUInt32BE(20), type: "png" };
  }
  // WEBP
  if (buf.subarray(0, 4).toString("ascii") === "RIFF" && buf.subarray(8, 12).toString("ascii") === "WEBP") {
    const chunk = buf.subarray(12, 16).toString("ascii");
    if (chunk === "VP8 " && buf.length >= 30) {
      return { width: buf.readUInt16LE(26) & 0x3fff, height: buf.readUInt16LE(28) & 0x3fff, type: "webp" };
    }
    if (chunk === "VP8L" && buf.length >= 25) {
      const b0 = buf[21], b1 = buf[22], b2 = buf[23], b3 = buf[24];
      const width = 1 + (((b1 & 0x3f) << 8) | b0);
      const height = 1 + (((b3 & 0x0f) << 10) | (b2 << 2) | ((b1 & 0xc0) >> 6));
      return { width, height, type: "webp" };
    }
    if (chunk === "VP8X" && buf.length >= 30) {
      const width = 1 + (buf[24] | (buf[25] << 8) | (buf[26] << 16));
      const height = 1 + (buf[27] | (buf[28] << 8) | (buf[29] << 16));
      return { width, height, type: "webp" };
    }
  }
  // JPEG
  if (buf[0] === 0xff && buf[1] === 0xd8) {
    let i = 2;
    while (i + 9 < buf.length) {
      if (buf[i] !== 0xff) { i++; continue; }
      const marker = buf[i + 1];
      if (marker === 0xd8 || marker === 0x01 || (marker >= 0xd0 && marker <= 0xd7)) { i += 2; continue; }
      if (marker === 0xd9 || marker === 0xda) break;
      const len = buf.readUInt16BE(i + 2);
      if (
        (marker >= 0xc0 && marker <= 0xc3) ||
        (marker >= 0xc5 && marker <= 0xc7) ||
        (marker >= 0xc9 && marker <= 0xcb) ||
        (marker >= 0xcd && marker <= 0xcf)
      ) {
        return { height: buf.readUInt16BE(i + 5), width: buf.readUInt16BE(i + 7), type: "jpg" };
      }
      if (len < 2) break;
      i += 2 + len;
    }
  }
  return null;
}

// 1. Check emblems
const emblemsDir = path.join(root, "public/emblems");
const emblemFiles = fs.existsSync(emblemsDir) ? fs.readdirSync(emblemsDir) : [];

// 2. Check all photos
const brokenPhotos = [];
const externalPhotos = [];
const wideOrAbnormalMayors = [];
const wideOrAbnormalCentral = [];
const wideOrAbnormalLocal = [];
const missingPhotoCentral = [];
const missingPhotoLocalPeople = [];
const allMayorsPhotos = [];

for (const n of allNodes) {
  const isLocal = n.id.startsWith("local-");
  const isGroup =
    n.id.startsWith("ly-caucus-") ||
    n.id.startsWith("local-caucus-") ||
    n.id.startsWith("local-city-") ||
    n.id === "local-gov-hub" ||
    n.id === "judicial-justices" ||
    n.id === "exam-committee-14" ||
    n.id === "cy-committee-6" ||
    n.category === "地方局處";

  if (!n.photoUrl) {
    if (!isGroup && !isLocal) missingPhotoCentral.push({ id: n.id, agency: n.agencyName, title: n.title, leader: n.leaderName });
    if (!isGroup && isLocal) missingPhotoLocalPeople.push({ id: n.id, agency: n.agencyName, title: n.title, leader: n.leaderName });
    continue;
  }

  if (n.photoUrl.startsWith("http")) {
    externalPhotos.push({ id: n.id, leader: n.leaderName, photoUrl: n.photoUrl });
    continue;
  }

  const diskPath = path.join(root, "public", n.photoUrl.replace(/^\//, ""));
  if (!fs.existsSync(diskPath)) {
    brokenPhotos.push({ id: n.id, leader: n.leaderName, photoUrl: n.photoUrl });
    continue;
  }

  if (n.photoUrl.startsWith("/emblems/")) continue;

  const dims = getImageDimensions(diskPath);
  const ratio = dims ? +(dims.width / dims.height).toFixed(2) : null;

  if (n.id.startsWith("local-gov-") && n.id !== "local-gov-hub") {
    allMayorsPhotos.push({ id: n.id, city: n.agencyName, name: n.leaderName, photoUrl: n.photoUrl, dims, ratio });
    if (!dims || ratio >= 1.2 || dims.width < 90 || dims.height < 90) {
      wideOrAbnormalMayors.push({ id: n.id, city: n.agencyName, name: n.leaderName, photoUrl: n.photoUrl, dims, ratio });
    }
  } else if (!isLocal) {
    if (!dims || ratio >= 1.35 || ratio <= 0.45 || dims.width < 80 || dims.height < 80) {
      wideOrAbnormalCentral.push({ id: n.id, agency: n.agencyName, name: n.leaderName, photoUrl: n.photoUrl, dims, ratio });
    }
  } else {
    if (!dims || ratio >= 1.35 || ratio <= 0.45 || dims.width < 80 || dims.height < 80) {
      wideOrAbnormalLocal.push({ id: n.id, agency: n.agencyName, title: n.title, name: n.leaderName, photoUrl: n.photoUrl, dims, ratio });
    }
  }
}

// 3. Check unnamed / agency-only nodes
const unnamedCentral = [];
const unnamedLocalExecs = [];
const localBureausWithoutHeads = [];
const childrenByParent = new Map();
for (const n of allNodes) {
  const arr = childrenByParent.get(n.parentId) || [];
  arr.push(n);
  childrenByParent.set(n.parentId, arr);
}

for (const n of allNodes) {
  const isLocal = n.id.startsWith("local-");
  const isKnownGroup =
    n.id.startsWith("ly-caucus-") ||
    n.id.startsWith("local-caucus-") ||
    n.id.startsWith("local-city-") ||
    n.id === "local-gov-hub" ||
    n.id === "judicial-justices" ||
    n.id === "exam-committee-14" ||
    n.id === "cy-committee-6";

  if (n.category === "地方局處") {
    const kids = childrenByParent.get(n.id) || [];
    if (kids.length === 0) localBureausWithoutHeads.push({ id: n.id, agency: n.agencyName, shortName: n.shortName });
    continue;
  }

  if (isKnownGroup) continue;

  const looksLikeOrgOrTitle =
    !n.leaderName ||
    n.leaderName === n.agencyName ||
    n.leaderName === n.shortName ||
    /(副縣長|副市長|秘書長|處長|局長|部長|署長|主任委員|院長|議長|首長|待查|縣政府|市政府)/.test(n.leaderName);

  if (looksLikeOrgOrTitle) {
    if (!isLocal) unnamedCentral.push({ id: n.id, agency: n.agencyName, title: n.title, leaderName: n.leaderName });
    else unnamedLocalExecs.push({ id: n.id, agency: n.agencyName, title: n.title, leaderName: n.leaderName });
  }
}

// 4. Check central multi-person nodes that might be missing deputies/members
const centralBranchesCheck = {
  presidentialOfficeChildren: (childrenByParent.get("president") || []).map(x => `${x.id}:${x.title}:${x.leaderName}`),
  poChildren: (childrenByParent.get("presidential-office") || []).map(x => `${x.id}:${x.title}:${x.leaderName}`),
  nscChildren: (childrenByParent.get("nsc") || []).map(x => `${x.id}:${x.title}:${x.leaderName}`),
  eyTopChildren: (childrenByParent.get("executive-yuan") || []).slice(0, 10).map(x => `${x.id}:${x.title}:${x.leaderName}`),
  lyTopChildren: (childrenByParent.get("legislative-yuan") || []).map(x => `${x.id}:${x.title}:${x.leaderName}`),
  jyTopChildren: (childrenByParent.get("judicial-yuan") || []).map(x => `${x.id}:${x.title}:${x.leaderName}`),
  jyJustices: (childrenByParent.get("judicial-justices") || []).map(x => `${x.id}:${x.title}:${x.leaderName}`),
  exyTopChildren: (childrenByParent.get("examination-yuan") || []).map(x => `${x.id}:${x.title}:${x.leaderName}`),
  exyMembers: (childrenByParent.get("exam-committee-14") || []).map(x => `${x.id}:${x.title}:${x.leaderName}`),
  cyTopChildren: (childrenByParent.get("control-yuan") || []).map(x => `${x.id}:${x.title}:${x.leaderName}`),
  cyAuditChildren: (childrenByParent.get("cy-audit") || []).map(x => `${x.id}:${x.title}:${x.leaderName}`),
};

console.log(JSON.stringify({
  totalNodes: allNodes.length,
  emblemFiles,
  brokenPhotosCount: brokenPhotos.length,
  externalPhotosCount: externalPhotos.length,
  allMayorsPhotos,
  wideOrAbnormalMayors,
  wideOrAbnormalCentralCount: wideOrAbnormalCentral.length,
  wideOrAbnormalCentral,
  wideOrAbnormalLocalCount: wideOrAbnormalLocal.length,
  wideOrAbnormalLocalSample: wideOrAbnormalLocal.slice(0, 30),
  missingPhotoCentralCount: missingPhotoCentral.length,
  missingPhotoCentralSample: missingPhotoCentral.slice(0, 20),
  missingPhotoLocalPeopleCount: missingPhotoLocalPeople.length,
  missingPhotoLocalPeopleSample: missingPhotoLocalPeople.slice(0, 20),
  unnamedCentral,
  unnamedLocalExecsCount: unnamedLocalExecs.length,
  unnamedLocalExecs,
  localBureausWithoutHeadsCount: localBureausWithoutHeads.length,
  centralBranchesCheck,
}, null, 2));
