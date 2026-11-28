declare module "d3-org-chart" {
  import type { HierarchyNode } from "d3-hierarchy";

  export interface OrgChartNodeData {
    _directSubordinates?: number;
    _directSubordinatesPaging?: number;
    _totalSubordinates?: number;
    _highlighted?: boolean;
    _upToTheRootHighlighted?: boolean;
    _expanded?: boolean;
    _centered?: boolean;
    _centeredWithDescendants?: boolean;
    _isFilterBridge?: boolean;
  }

  export type OrgChartHierarchyNode<T> = HierarchyNode<T & OrgChartNodeData> & {
    width: number;
    height: number;
    x?: number;
    y?: number;
    _children?: OrgChartHierarchyNode<T>[] | null;
  };

  export type OrgChartLayout = "top" | "bottom" | "left" | "right";

  export interface OrgChartButtonContext<T> {
    node: OrgChartHierarchyNode<T>;
    state: {
      layout: OrgChartLayout;
    };
  }

  export class OrgChart<T extends object = Record<string, unknown>> {
    constructor();
    container(selector: string | HTMLElement): this;
    data(data: T[]): this;
    svgWidth(width: number): this;
    svgHeight(height: number): this;
    initialExpandLevel(level: number): this;
    initialZoom(zoomLevel: number): this;
    layout(layout: OrgChartLayout): this;
    compact(isCompact: boolean): this;
    rootMargin(margin: number): this;
    nodeId(accessor: (d: T) => string): this;
    parentNodeId(accessor: (d: T) => string): this;
    nodeWidth(accessor: (d: OrgChartHierarchyNode<T>) => number): this;
    nodeHeight(accessor: (d: OrgChartHierarchyNode<T>) => number): this;
    childrenMargin(accessor: (d: OrgChartHierarchyNode<T>) => number): this;
    compactMarginBetween(accessor: (d: OrgChartHierarchyNode<T>) => number): this;
    compactMarginPair(accessor: (d: OrgChartHierarchyNode<T>) => number): this;
    neighbourMargin(
      accessor: (
        n1: OrgChartHierarchyNode<T>,
        n2: OrgChartHierarchyNode<T>,
      ) => number,
    ): this;
    siblingsMargin(accessor: (d: OrgChartHierarchyNode<T>) => number): this;
    nodeButtonWidth(accessor: (d: OrgChartHierarchyNode<T>) => number): this;
    nodeButtonHeight(accessor: (d: OrgChartHierarchyNode<T>) => number): this;
    nodeButtonX(accessor: (d: OrgChartHierarchyNode<T>) => number): this;
    nodeButtonY(accessor: (d: OrgChartHierarchyNode<T>) => number): this;
    scaleExtent(extent: [number, number]): this;
    duration(ms: number): this;
    setActiveNodeCentered(centered: boolean): this;
    nodeContent(accessor: (d: OrgChartHierarchyNode<T>) => string): this;
    buttonContent(accessor: (ctx: OrgChartButtonContext<T>) => string): this;
    onNodeClick(callback: (d: OrgChartHierarchyNode<T>) => void): this;
    onExpandOrCollapse(callback: (d: OrgChartHierarchyNode<T>) => void): this;
    nodeUpdate(
      callback: (
        this: SVGGElement,
        d: OrgChartHierarchyNode<T>,
        index: number,
        arr: SVGGElement[],
      ) => void,
    ): this;
    linkUpdate(
      callback: (
        this: SVGPathElement,
        d: OrgChartHierarchyNode<T>,
        index: number,
        arr: SVGPathElement[],
      ) => void,
    ): this;
    render(): this;
    fit(options?: {
      animate?: boolean;
      nodes?: OrgChartHierarchyNode<T>[];
      scale?: boolean;
      onCompleted?: () => void;
    }): this;
    zoomIn(): this;
    zoomOut(): this;
    expandAll(): this;
    collapseAll(): this;
    setExpanded(id: string, expandedFlag?: boolean): this;
    setCentered(id: string): this;
    setHighlighted(id: string): this;
    setUpToTheRootHighlighted(id: string): this;
    clearHighlighting(): this;
    clear(): this;
  }
}
