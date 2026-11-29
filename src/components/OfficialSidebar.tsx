"use client";

import { useState } from "react";
import {
  Briefcase,
  Building2,
  Calendar,
  ChevronRight,
  Database,
  ExternalLink,
  GraduationCap,
  History,
  Info,
  MapPin,
  Users,
  X,
} from "lucide-react";
import type { GovOfficialNode, GovTermRecord } from "@/data/tw-central-gov";
import {
  isHistoricalTermRecord,
  isPendingTermRecord,
} from "@/lib/gov-data-loader";
import {
  getAncestors,
  getHostname,
  getLeaderInitial,
  getNodeVisualTheme,
  getPartyStyle,
  isEmblemAsset,
} from "@/lib/gov-theme";

interface OfficialSidebarProps {
  official: GovOfficialNode | null;
  allNodes: GovOfficialNode[];
  nodesById: Map<string, GovOfficialNode>;
  onSelectNode: (id: string) => void;
  onClose: () => void;
}

function ChildAvatar({ child }: { child: GovOfficialNode }) {
  const [imgFailed, setImgFailed] = useState(false);
  const childTheme = getNodeVisualTheme(child);
  const isEmblem = isEmblemAsset(child.photoUrl);

  if (child.photoUrl && !imgFailed) {
    return (
      /* eslint-disable-next-line @next/next/no-img-element */
      <img
        src={child.photoUrl}
        alt={child.leaderName}
        loading="lazy"
        referrerPolicy="no-referrer"
        onError={() => setImgFailed(true)}
        className={`h-8 w-8 shrink-0 rounded-lg ${
          isEmblem
            ? "border border-slate-200 bg-white p-1 object-contain"
            : "object-cover object-top"
        }`}
      />
    );
  }

  return (
    <span
      className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg text-xs font-bold"
      style={{
        backgroundColor: childTheme.avatarBgHex ?? childTheme.accentHex,
        color: childTheme.avatarTextHex ?? "#ffffff",
      }}
    >
      {getLeaderInitial(child.leaderName, child)}
    </span>
  );
}

function formatTermDateRange(term: GovTermRecord): string {
  if (term.startDate && term.endDate) {
    return `${term.startDate} ～ ${term.endDate}`;
  }
  if (term.startDate) {
    return isPendingTermRecord(term)
      ? `預定 ${term.startDate} 就職`
      : `${term.startDate} 起`;
  }
  if (term.endDate) {
    return `至 ${term.endDate} 卸任`;
  }
  return "";
}

function getTermStatusBadge(term: GovTermRecord): {
  label: string;
  className: string;
} {
  if (isPendingTermRecord(term)) {
    return {
      label: term.status || "當選待就職",
      className:
        "bg-indigo-50 text-indigo-700 ring-1 ring-inset ring-indigo-600/20",
    };
  }
  if (isHistoricalTermRecord(term)) {
    return {
      label: term.status === "卸任" ? "歷史任期／已卸任" : `歷史任期（${term.status}）`,
      className:
        "bg-amber-50 text-amber-800 ring-1 ring-inset ring-amber-600/25",
    };
  }
  return {
    label: term.status || "現任",
    className:
      "bg-emerald-50 text-emerald-700 ring-1 ring-inset ring-emerald-600/20",
  };
}

export function OfficialSidebar({
  official,
  allNodes,
  nodesById,
  onSelectNode,
  onClose,
}: OfficialSidebarProps) {
  const [failedPhotoUrl, setFailedPhotoUrl] = useState<string | null>(null);

  if (!official) {
    return null;
  }

  const branchTheme = getNodeVisualTheme(official);
  const partyStyle = getPartyStyle(official.party);
  const ancestors = getAncestors(official, nodesById);
  const directChildren = allNodes.filter((n) => n.parentId === official.id);
  const showPhoto =
    Boolean(official.photoUrl) && failedPhotoUrl !== official.photoUrl;
  const isEmblem = isEmblemAsset(official.photoUrl);

  return (
    <aside
      aria-label="首長詳細資料側邊欄"
      className="fixed inset-y-0 right-0 z-40 flex w-full max-w-[420px] flex-col border-l border-slate-200/90 bg-white/95 shadow-2xl backdrop-blur-md transition-transform duration-200 lg:static lg:z-20 lg:w-[400px] lg:shrink-0 lg:shadow-none xl:w-[420px]"
    >
      {/* Top accent strip */}
      <div
        className="h-1.5 w-full shrink-0"
        style={{ backgroundColor: branchTheme.accentHex }}
      />

      {/* Header */}
      <div className="flex items-start justify-between gap-3 border-b border-slate-100 px-5 py-4">
        <div className="min-w-0">
          {/* Hierarchy breadcrumb */}
          <nav
            aria-label="機關隸屬層級"
            className="mb-2 flex flex-wrap items-center gap-1 text-xs text-slate-500"
          >
            {ancestors.map((item, idx) => {
              const isCurrent = item.id === official.id;
              return (
                <span key={item.id} className="inline-flex items-center gap-1">
                  {idx > 0 && (
                    <ChevronRight className="h-3 w-3 shrink-0 text-slate-300" />
                  )}
                  {isCurrent ? (
                    <span className="font-medium text-slate-700">
                      {item.shortName || item.agencyName}
                    </span>
                  ) : (
                    <button
                      type="button"
                      onClick={() => onSelectNode(item.id)}
                      className="rounded px-1 py-0.5 transition-colors hover:bg-slate-100 hover:text-slate-900"
                    >
                      {item.shortName || item.agencyName}
                    </button>
                  )}
                </span>
              );
            })}
          </nav>

          <div className="flex flex-wrap items-center gap-1.5">
            <span
              className={`inline-flex items-center gap-1.5 rounded-full px-2.5 py-0.5 text-xs font-medium ring-1 ring-inset ${branchTheme.badgeClass}`}
            >
              <span
                className={`h-1.5 w-1.5 rounded-full ${branchTheme.dotClass}`}
              />
              {official.category}
            </span>
            <span
              className={`inline-flex items-center gap-1.5 rounded-full px-2.5 py-0.5 text-xs font-medium ring-1 ring-inset ${partyStyle.badgeClass}`}
            >
              <span
                className={`h-1.5 w-1.5 rounded-full ${partyStyle.dotClass}`}
              />
              {official.party}
            </span>
            {official.rankTier && (
              <span className="inline-flex items-center rounded-full bg-slate-100 px-2 py-0.5 text-[11px] font-medium text-slate-600">
                第 {official.level + 1} 層・{official.rankTier}
              </span>
            )}
            {official.isHistoricalView && (
              <span className="inline-flex items-center gap-1 rounded-full bg-amber-100 px-2.5 py-0.5 text-xs font-semibold text-amber-900 ring-1 ring-inset ring-amber-600/30">
                <History className="h-3 w-3" />
                歷史任期／已卸任
              </span>
            )}
          </div>
        </div>

        <button
          type="button"
          onClick={onClose}
          aria-label="關閉側邊欄"
          className="rounded-lg p-1.5 text-slate-400 transition-colors hover:bg-slate-100 hover:text-slate-700"
        >
          <X className="h-5 w-5" />
        </button>
      </div>

      {/* Scrollable Body */}
      <div className="flex-1 overflow-y-auto px-5 py-5">
        {/* Identity Card with Official Headshot / Party Emblem + Graceful Fallback */}
        <div className="flex items-center gap-4 rounded-2xl border border-slate-200/80 bg-slate-50/70 p-4">
          {showPhoto ? (
            /* eslint-disable-next-line @next/next/no-img-element */
            <img
              key={official.photoUrl}
              src={official.photoUrl}
              alt={`${official.agencyName}${official.title}${official.leaderName}`}
              referrerPolicy="no-referrer"
              onError={() => setFailedPhotoUrl(official.photoUrl)}
              className={`h-20 w-20 shrink-0 rounded-2xl shadow-sm ring-2 ring-white ${
                isEmblem
                  ? "border border-slate-200/80 bg-white p-2 object-contain"
                  : "object-cover object-top"
              }`}
            />
          ) : (
            <div
              className={`flex h-16 w-16 shrink-0 items-center justify-center rounded-2xl text-2xl font-bold shadow-sm ring-2 ring-white ${
                branchTheme.avatarBgHex
                  ? ""
                  : `bg-gradient-to-br text-white ${branchTheme.avatarBgClass}`
              }`}
              style={
                branchTheme.avatarBgHex
                  ? {
                      backgroundColor: branchTheme.avatarBgHex,
                      color: branchTheme.avatarTextHex ?? "#ffffff",
                    }
                  : undefined
              }
              aria-hidden="true"
            >
              {getLeaderInitial(official.leaderName, official)}
            </div>
          )}

          <div className="min-w-0 flex-1">
            <div className="flex items-center gap-1.5 text-xs font-medium text-slate-500">
              <Building2 className="h-3.5 w-3.5 shrink-0 text-slate-400" />
              <span className="truncate">{official.agencyName}</span>
            </div>
            <h2 className="mt-0.5 text-2xl font-bold tracking-tight text-slate-900">
              {official.leaderName}
            </h2>
            <p className="mt-0.5 text-sm font-medium text-slate-600">
              {official.title}
            </p>
            {official.termLabel && (
              <p className="mt-1 text-xs text-slate-400">
                {official.termLabel}
                {official.isHistoricalView && official.termEndDate
                  ? `（至 ${official.termEndDate} 卸任）`
                  : ""}
              </p>
            )}
          </div>
        </div>

        {/* 歷任時間軸（當該職位有多筆 terms 紀錄時顯示） */}
        {official.termHistory && official.termHistory.length > 1 && (
          <section className="mt-5">
            <div className="mb-3 flex items-center gap-2">
              <div className="flex h-7 w-7 items-center justify-center rounded-lg bg-amber-50 text-amber-700 ring-1 ring-inset ring-amber-600/20">
                <History className="h-4 w-4" />
              </div>
              <h3 className="text-sm font-semibold tracking-wide text-slate-900">
                歷任時間軸
              </h3>
              <span className="ml-auto rounded-full bg-slate-100 px-2 py-0.5 text-[11px] font-medium text-slate-600">
                共 {official.termHistory.length} 筆任期
              </span>
            </div>

            <ol className="relative ml-2.5 space-y-2.5 border-l-2 border-slate-200 pl-4">
              {official.termHistory.map((term) => {
                const termParty = getPartyStyle(term.party);
                const statusBadge = getTermStatusBadge(term);
                const dateRange = formatTermDateRange(term);
                const isDisplayedTerm =
                  (official.isHistoricalView && isHistoricalTermRecord(term)) ||
                  (!official.isHistoricalView && term.isCurrent);
                const sourceUrl =
                  term.officialSourceUrl || official.officialSourceUrl;

                return (
                  <li
                    key={term.id}
                    className={`relative rounded-xl border p-3 transition-colors ${
                      isDisplayedTerm
                        ? "border-slate-300 bg-slate-50/90 shadow-2xs"
                        : "border-slate-100 bg-white"
                    }`}
                  >
                    <span
                      className="absolute -left-[22px] top-4 h-2.5 w-2.5 rounded-full border-2 border-white shadow-xs"
                      style={{
                        backgroundColor: isDisplayedTerm
                          ? branchTheme.accentHex
                          : "#94a3b8",
                      }}
                    />
                    <div className="flex flex-wrap items-center justify-between gap-1.5">
                      <div className="flex flex-wrap items-center gap-1.5">
                        <span className="text-sm font-bold text-slate-900">
                          {term.leaderName}
                        </span>
                        <span
                          className={`inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-[11px] font-medium ring-1 ring-inset ${termParty.badgeClass}`}
                        >
                          <span
                            className={`h-1.5 w-1.5 rounded-full ${termParty.dotClass}`}
                          />
                          {term.party}
                        </span>
                      </div>
                      <span
                        className={`inline-flex items-center rounded-full px-2 py-0.5 text-[11px] font-semibold ${statusBadge.className}`}
                      >
                        {statusBadge.label}
                      </span>
                    </div>

                    <div className="mt-1.5 flex flex-wrap items-center justify-between gap-2 text-xs text-slate-500">
                      <div className="flex flex-wrap items-center gap-2">
                        {term.termLabel && (
                          <span className="font-medium text-slate-700">
                            {term.termLabel}
                          </span>
                        )}
                        {dateRange && (
                          <span className="inline-flex items-center gap-1 text-slate-500">
                            <Calendar className="h-3 w-3 shrink-0 text-slate-400" />
                            {dateRange}
                          </span>
                        )}
                      </div>

                      {sourceUrl && (
                        <a
                          href={sourceUrl}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="inline-flex items-center gap-1 font-medium text-[#1e3a5f] hover:underline"
                        >
                          <span>來源</span>
                          <ExternalLink className="h-3 w-3" />
                        </a>
                      )}
                    </div>
                  </li>
                );
              })}
            </ol>
          </section>
        )}

        {/* Legislator Constituency / Committee Metadata */}
        {(official.constituency || official.committee) && (
          <div className="mt-3 grid grid-cols-1 gap-2 rounded-xl border border-rose-100 bg-rose-50/50 px-3.5 py-2.5 text-xs text-rose-950">
            {official.constituency && (
              <div className="flex items-center gap-2">
                <MapPin className="h-3.5 w-3.5 shrink-0 text-rose-600" />
                <span className="font-medium">選區：</span>
                <span>{official.constituency}</span>
              </div>
            )}
            {official.committee && (
              <div className="flex items-center gap-2">
                <Users className="h-3.5 w-3.5 shrink-0 text-rose-600" />
                <span className="font-medium">委員會：</span>
                <span>{official.committee}</span>
              </div>
            )}
          </div>
        )}

        {/* Optional Note */}
        {official.note && (
          <div className="mt-3 flex items-start gap-2.5 rounded-xl border border-amber-200/70 bg-amber-50/70 px-3.5 py-2.5 text-xs leading-relaxed text-amber-900">
            <Info className="mt-0.5 h-4 w-4 shrink-0 text-amber-600" />
            <span>{official.note}</span>
          </div>
        )}

        {/* Education */}
        <section className="mt-6">
          <div className="mb-3 flex items-center gap-2">
            <div className="flex h-7 w-7 items-center justify-center rounded-lg bg-slate-100 text-slate-700">
              <GraduationCap className="h-4 w-4" />
            </div>
            <h3 className="text-sm font-semibold tracking-wide text-slate-900">
              學歷
            </h3>
            <span className="ml-auto text-xs text-slate-400">
              {official.education.length} 項
            </span>
          </div>
          <ul className="space-y-2">
            {official.education.map((edu, index) => (
              <li
                key={`${official.id}-edu-${index}`}
                className="flex items-start gap-2.5 rounded-xl border border-slate-100 bg-white px-3.5 py-2.5 text-sm leading-relaxed text-slate-700 shadow-[0_1px_2px_rgba(15,23,42,0.03)]"
              >
                <span
                  className="mt-2 h-1.5 w-1.5 shrink-0 rounded-full"
                  style={{ backgroundColor: branchTheme.accentHex }}
                />
                <span>{edu}</span>
              </li>
            ))}
          </ul>
        </section>

        {/* Experience */}
        <section className="mt-6">
          <div className="mb-3 flex items-center gap-2">
            <div className="flex h-7 w-7 items-center justify-center rounded-lg bg-slate-100 text-slate-700">
              <Briefcase className="h-4 w-4" />
            </div>
            <h3 className="text-sm font-semibold tracking-wide text-slate-900">
              主要經歷
            </h3>
            <span className="ml-auto text-xs text-slate-400">
              {official.experience.length} 項
            </span>
          </div>
          <ol className="relative ml-2.5 space-y-2.5 border-l border-slate-200 pl-4">
            {official.experience.map((exp, index) => (
              <li
                key={`${official.id}-exp-${index}`}
                className="relative text-sm leading-relaxed text-slate-700"
              >
                <span
                  className="absolute -left-[21px] top-2 h-2 w-2 rounded-full border-2 border-white shadow-xs"
                  style={{
                    backgroundColor:
                      index === 0 ? branchTheme.accentHex : "#94a3b8",
                  }}
                />
                <span className={index === 0 ? "font-medium text-slate-900" : ""}>
                  {exp}
                </span>
              </li>
            ))}
          </ol>
        </section>

        {/* Direct Subordinates Quick-Jump */}
        {directChildren.length > 0 && (
          <section className="mt-6">
            <div className="mb-3 flex items-center gap-2">
              <div className="flex h-7 w-7 items-center justify-center rounded-lg bg-slate-100 text-slate-700">
                <Users className="h-4 w-4" />
              </div>
              <h3 className="text-sm font-semibold tracking-wide text-slate-900">
                直屬機關與人員
              </h3>
              <span className="ml-auto text-xs text-slate-400">
                {directChildren.length} 筆
              </span>
            </div>
            <div className="grid max-h-72 grid-cols-1 gap-1.5 overflow-y-auto pr-1">
              {directChildren.map((child) => (
                <button
                  key={child.id}
                  type="button"
                  onClick={() => onSelectNode(child.id)}
                  className="group flex items-center justify-between gap-2 rounded-xl border border-slate-200/70 bg-slate-50/50 px-3 py-2 text-left transition-all hover:border-slate-300 hover:bg-white hover:shadow-xs"
                >
                  <div className="flex min-w-0 items-center gap-2.5">
                    <ChildAvatar key={child.id} child={child} />
                    <div className="min-w-0">
                      <div className="truncate text-xs font-medium text-slate-500">
                        {child.constituency || child.agencyName}・{child.title}
                      </div>
                      <div className="truncate text-sm font-semibold text-slate-800 group-hover:text-slate-950">
                        {child.leaderName}
                      </div>
                    </div>
                  </div>
                  <ChevronRight className="h-4 w-4 shrink-0 text-slate-300 transition-transform group-hover:translate-x-0.5 group-hover:text-slate-600" />
                </button>
              ))}
            </div>
          </section>
        )}

        {/* Official Agency Code & Data Source Tag */}
        {(official.agencyCode || official.dataSource) && (
          <div className="mt-6 flex flex-wrap items-center gap-2 border-t border-slate-100 pt-4 text-[11px] text-slate-400">
            <Database className="h-3.5 w-3.5 shrink-0" />
            {official.agencyCode && <span>機關代碼：{official.agencyCode}</span>}
            {official.dataSource && <span>・來源：{official.dataSource}</span>}
          </div>
        )}
      </div>

      {/* Footer Official Source Link */}
      <div className="border-t border-slate-100 bg-slate-50/80 px-5 py-4">
        <a
          href={official.officialSourceUrl}
          target="_blank"
          rel="noopener noreferrer"
          className="flex w-full items-center justify-between gap-3 rounded-xl bg-slate-900 px-4 py-3 text-sm font-medium text-white shadow-xs transition-colors hover:bg-slate-800"
        >
          <span className="flex min-w-0 flex-col">
            <span className="text-xs font-normal text-slate-300">
              官方來源網站
            </span>
            <span className="truncate font-semibold">
              {getHostname(official.officialSourceUrl)}
            </span>
          </span>
          <ExternalLink className="h-4 w-4 shrink-0 text-slate-300" />
        </a>
      </div>
    </aside>
  );
}
