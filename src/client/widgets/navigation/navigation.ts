// The navigation map: the map, optionally Nav2's global and local costmaps
// and planned path over it, the laser scan where TF puts it (its points on the
// map's walls: the robot is localized), and the robot where TF puts it, its
// footprint Nav2's. Its tools set a pose estimate (as
// RViz's 2D Pose Estimate, for AMCL) and send navigation goals (as RViz's Nav2
// Goal): press on the map where the robot is or should go, drag towards where
// it faces, release. Drag to pan, scroll or pinch to zoom.

import { useCallback, useEffect, useRef, useState } from 'react';

import type { GridInfo, GridStyle, OverlayKind, PathUpdate, Transform2D } from '../../../shared/protocol.ts';
import { MapIcon } from '../../icons.tsx';
import { notify } from '../../notifications.tsx';
import { useConnection, useTf } from '../../target.tsx';
import type { Point } from '../affine.ts';
import type { Surface } from '../surface.ts';
import type { WidgetBase } from '../types.ts';
import {
  describePose,
  drawScene,
  fitLayer,
  LAYERS,
  SCAN_STALE_MS,
  STALE_MS,
  worldToCanvas,
  zoomView,
  type Layer,
  type LayerName,
  type Scene,
  type Tool,
  type View,
} from './scene.ts';

export interface NavigationConfig {
  mapTopic: string;
  showGlobalCostmap: boolean;
  globalCostmapTopic: string;
  showLocalCostmap: boolean;
  localCostmapTopic: string;
  showPlan: boolean;
  planTopic: string;
  showScan: boolean;
  scanTopic: string;
  showFootprint: boolean;
  footprintTopic: string;
  goalTopic: string;
  poseTopic: string;
  mapFrame: string;
  robotFrame: string;
}

// A press dragged less than this sets the position only, facing +x
const DRAG_PX = 6;
// The goal's marker goes once the robot is this close to it
const GOAL_REACHED_M = 0.25;

type Gesture =
  | { kind: 'pan' }
  | { kind: 'pinch'; distance: number; center: Point }
  | { kind: 'place'; tool: Tool; pointerId: number; anchor: Point; start: Point };

// Where the robot is, or why that is not known
export interface NavigationReadout {
  text: string;
  state: 'live' | 'stale' | 'error';
}

export const HINTS: Record<Tool, string> = {
  goal: 'Press where the robot should go, drag towards where it should face',
  pose: 'Press where the robot is, drag towards where it faces',
};

// Draws the map on the surface; its gestures are the pointers' (pointerDown
// and the like, by the pointer's id, where in the surface)
export function useNavigation(config: NavigationConfig, surface: Surface) {
  const connection = useConnection();
  const view = useRef<View | null>(null);
  // What the view was last fitted to. The map, whenever it comes, replaces a
  // view fitted to something else, but not one the user moved.
  const fittedTo = useRef<'map' | 'costmap' | 'robot' | 'user' | null>(null);
  const layers = useRef<Partial<Record<LayerName, Layer>>>({});
  // The frame of each layer, to place it in the map frame
  const [layerFrames, setLayerFrames] = useState<Record<LayerName, string>>({ map: '', global: '', local: '' });
  const [mapStatus, setMapStatus] = useState({ state: 'waiting', message: 'Connecting…' });
  const [tool, setTool] = useState<Tool | null>(null);
  const [follow, setFollow] = useState(false);
  const goal = useRef<Transform2D | null>(null);
  const plan = useRef<PathUpdate | null>(null);
  const [planFrame, setPlanFrame] = useState('');
  // The scan's points in the map frame, and when they came (the page's clock)
  const scan = useRef<{ points: number[]; at: number } | null>(null);
  // The footprint, in the robot's frame
  const footprint = useRef<number[] | null>(null);
  // Why the scan or the footprint cannot be shown
  const [overlayErrors, setOverlayErrors] = useState<Record<OverlayKind, string | null>>({ scan: null, footprint: null });
  const preview = useRef<Scene['preview']>(null);
  const pointers = useRef(new Map<number, Point>());
  const gesture = useRef<Gesture | null>(null);

  const mapFrame = config.mapFrame.trim();
  const robot = useTf(mapFrame, config.robotFrame);
  // Layers in another frame (Nav2's local costmap: odom) are placed by TF
  const frameOf = (name: LayerName) => (layerFrames[name] && layerFrames[name] !== mapFrame ? layerFrames[name] : '');
  const tfs = {
    map: useTf(mapFrame, frameOf('map')),
    global: useTf(mapFrame, frameOf('global')),
    local: useTf(mapFrame, frameOf('local')),
  };
  const placements: Scene['placements'] = {};
  for (const name of LAYERS) {
    placements[name] = frameOf(name) ? (tfs[name]?.transform ?? null) : { x: 0, y: 0, yaw: 0 };
  }
  const planTf = useTf(mapFrame, planFrame && planFrame !== mapFrame ? planFrame : '');
  const planPlacement = planFrame && planFrame !== mapFrame ? (planTf?.transform ?? null) : { x: 0, y: 0, yaw: 0 };

  // What drawScene() draws: what the last render computed, and the latest of
  // what arrives between renders (plan, goal, preview), read when the frame comes
  const scene = useRef({ layers: layers.current, placements, planPlacement, robot });
  scene.current = { layers: layers.current, placements, planPlacement, robot };
  // Whether there is anything to fit it to
  const fitView = useCallback((width: number, height: number): boolean => {
    for (const name of LAYERS) {
      const layer = layers.current[name];
      const placement = scene.current.placements[name];
      if (layer && placement) {
        view.current = fitLayer(layer, placement, width, height);
        fittedTo.current = name === 'map' ? 'map' : 'costmap';
        return true;
      }
    }
    const pose = scene.current.robot?.transform;
    if (pose) {
      view.current = { x: pose.x, y: pose.y, scale: 50 };
      fittedTo.current = 'robot';
      return true;
    }
    return false;
  }, []);

  const frame = useRef(0);
  const redraw = useCallback(() => {
    frame.current ||= requestAnimationFrame(() => {
      frame.current = 0;
      surface.draw((context, width, height, ratio) => {
        // The map may have come before the surface had a size
        if (!view.current && !fitView(width / ratio, height / ratio)) {
          return;
        }
        const { planPlacement: placement, ...rest } = scene.current;
        const drawn: Scene = {
          ...rest,
          plan: plan.current && placement ? { points: plan.current.points, placement } : null,
          scan: scan.current && {
            points: scan.current.points,
            stale: Date.now() - scan.current.at > SCAN_STALE_MS,
          },
          footprint: footprint.current,
          goal: goal.current,
          preview: preview.current,
        };
        drawScene(context, view.current!, drawn, width, height, ratio);
      });
    });
  }, [fitView, surface]);
  useEffect(redraw);
  useEffect(() => () => cancelAnimationFrame(frame.current), []);

  const fit = useCallback(() => {
    const { width, height } = surface.size();
    if (width > 0 && height > 0) {
      fitView(width, height);
    }
    redraw();
  }, [fitView, redraw, surface]);

  // ── Layers ──
  const subscribeLayer = useCallback(
    (name: LayerName, topic: string, style: GridStyle, maxFps: number) => {
      let current = true;
      const unsubscribe = connection.subscribeGrid(
        { topic, style, maxFps },
        {
          status: (state, message) => name === 'map' && setMapStatus({ state, message }),
          frame: async (file, { meta }) => {
            const image = await createImageBitmap(file);
            if (!current) {
              image.close();
              return;
            }
            const info = meta as GridInfo;
            layers.current[name]?.image.close();
            layers.current[name] = { image, info };
            setLayerFrames((frames) => (frames[name] === info.frameId ? frames : { ...frames, [name]: info.frameId }));
            const fitted = fittedTo.current;
            if (name === 'map' ? fitted !== 'map' && fitted !== 'user' : fitted === null || fitted === 'robot') {
              fit();
            }
            redraw();
          },
        },
      );
      return () => {
        current = false;
        unsubscribe();
        layers.current[name]?.image.close();
        delete layers.current[name];
        redraw();
      };
    },
    [connection, fit, redraw],
  );

  const mapTopic = config.mapTopic.trim();
  useEffect(() => {
    if (!mapTopic) {
      setMapStatus({ state: 'error', message: 'No map topic: set one in edit mode' });
      return;
    }
    setMapStatus({ state: 'waiting', message: 'Connecting…' });
    return subscribeLayer('map', mapTopic, 'map', 1);
  }, [mapTopic, subscribeLayer]);

  const globalTopic = config.showGlobalCostmap ? config.globalCostmapTopic.trim() : '';
  useEffect(() => (globalTopic ? subscribeLayer('global', globalTopic, 'costmap', 1) : undefined), [globalTopic, subscribeLayer]);

  const localTopic = config.showLocalCostmap ? config.localCostmapTopic.trim() : '';
  useEffect(() => (localTopic ? subscribeLayer('local', localTopic, 'costmap', 4) : undefined), [localTopic, subscribeLayer]);

  // ── Plan ──
  const planTopic = config.showPlan ? config.planTopic.trim() : '';
  useEffect(() => {
    if (!planTopic) {
      return;
    }
    const unsubscribe = connection.subscribePath({ topic: planTopic }, (update) => {
      plan.current = update;
      // Its placement comes with the next render, which redraws
      setPlanFrame(update.frameId);
      redraw();
    });
    return () => {
      unsubscribe();
      plan.current = null;
      setPlanFrame('');
      redraw();
    };
  }, [connection, planTopic, redraw]);

  // ── Scan and footprint ──
  const setOverlayError = useCallback(
    (kind: OverlayKind, error: string | null) =>
      setOverlayErrors((errors) => (errors[kind] === error ? errors : { ...errors, [kind]: error })),
    [],
  );

  const scanTopic = config.showScan ? config.scanTopic.trim() : '';
  useEffect(() => {
    if (!scanTopic || !mapFrame) {
      return;
    }
    // A scan no longer coming fades, whatever else redraws
    let staleTimer: ReturnType<typeof setTimeout> | undefined;
    const unsubscribe = connection.subscribeOverlay(
      { kind: 'scan', topic: scanTopic, frame: mapFrame },
      {
        status: (state, message) => setOverlayError('scan', state === 'error' ? message : null),
        overlay: (update) => {
          scan.current = update.error ? null : { points: update.points, at: Date.now() };
          setOverlayError('scan', update.error);
          clearTimeout(staleTimer);
          staleTimer = setTimeout(redraw, SCAN_STALE_MS + 50);
          redraw();
        },
      },
    );
    return () => {
      unsubscribe();
      clearTimeout(staleTimer);
      scan.current = null;
      setOverlayError('scan', null);
      redraw();
    };
  }, [connection, scanTopic, mapFrame, redraw, setOverlayError]);

  const footprintTopic = config.showFootprint ? config.footprintTopic.trim() : '';
  const robotFrame = config.robotFrame.trim();
  useEffect(() => {
    if (!footprintTopic || !robotFrame) {
      return;
    }
    const unsubscribe = connection.subscribeOverlay(
      { kind: 'footprint', topic: footprintTopic, frame: robotFrame },
      {
        status: (state, message) => setOverlayError('footprint', state === 'error' ? message : null),
        overlay: (update) => {
          footprint.current = update.error ? null : update.points;
          setOverlayError('footprint', update.error);
          redraw();
        },
      },
    );
    return () => {
      unsubscribe();
      footprint.current = null;
      setOverlayError('footprint', null);
      redraw();
    };
  }, [connection, footprintTopic, robotFrame, redraw, setOverlayError]);

  // ── Robot ──
  useEffect(() => {
    const pose = robot?.transform;
    if (pose && goal.current && Math.hypot(pose.x - goal.current.x, pose.y - goal.current.y) < GOAL_REACHED_M) {
      goal.current = null;
    }
    if (follow && pose && view.current) {
      view.current = { ...view.current, x: pose.x, y: pose.y };
    } else if (!view.current && pose) {
      fit();
    }
  }, [robot, follow, fit]);

  // ── Gestures ──
  const zoomAt = useCallback(
    (point: Point, factor: number) => {
      if (view.current) {
        const { width, height } = surface.size();
        fittedTo.current = 'user';
        view.current = zoomView(view.current, point, factor, width, height);
        redraw();
      }
    },
    [redraw, surface],
  );

  const dropTool = useCallback(() => setTool(null), []);

  const toWorld = (point: Point) => {
    const { width, height } = surface.size();
    return worldToCanvas(view.current!, width, height).inverse().apply(point);
  };

  const pinch = () => {
    const [a, b] = [...pointers.current.values()];
    return { distance: Math.hypot(a.x - b.x, a.y - b.y), center: { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 } };
  };

  const publish = (kind: Tool, pose: Transform2D) => {
    const sent = connection.send({
      type: 'pose',
      topic: kind === 'goal' ? config.goalTopic.trim() : config.poseTopic.trim(),
      covariance: kind === 'pose',
      frameId: mapFrame,
      ...pose,
    });
    if (!sent) {
      notify('Not connected to the robot', 'error');
      return;
    }
    if (kind === 'goal') {
      goal.current = pose;
    }
    notify(`${kind === 'goal' ? 'Goal' : 'Pose estimate'} sent: ${describePose(pose)}`);
  };

  // Whether it is followed: not before there is something to see
  const pointerDown = (id: number, point: Point): boolean => {
    if (!view.current) {
      return false;
    }
    pointers.current.set(id, point);
    if (pointers.current.size === 2) {
      // A second finger: zoom, whatever the first one was doing
      preview.current = null;
      gesture.current = { kind: 'pinch', ...pinch() };
    } else if (pointers.current.size === 1 && tool) {
      const anchor = toWorld(point);
      gesture.current = { kind: 'place', tool, pointerId: id, anchor, start: point };
      preview.current = { tool, pose: { x: anchor.x, y: anchor.y, yaw: 0 } };
    } else if (pointers.current.size === 1) {
      gesture.current = { kind: 'pan' };
    }
    redraw();
    return true;
  };

  const pointerMove = (id: number, point: Point) => {
    const previous = pointers.current.get(id);
    const current = view.current;
    if (!previous || !current) {
      return;
    }
    pointers.current.set(id, point);
    const g = gesture.current;
    if (g?.kind === 'place') {
      const target = toWorld(point);
      const dragged = Math.hypot(point.x - g.start.x, point.y - g.start.y) > DRAG_PX;
      preview.current = {
        tool: g.tool,
        pose: { ...g.anchor, yaw: dragged ? Math.atan2(target.y - g.anchor.y, target.x - g.anchor.x) : 0 },
      };
    } else if (g?.kind === 'pan') {
      fittedTo.current = 'user';
      view.current = {
        ...current,
        x: current.x - (point.x - previous.x) / current.scale,
        y: current.y + (point.y - previous.y) / current.scale,
      };
      setFollow(false);
    } else if (g?.kind === 'pinch' && pointers.current.size === 2) {
      const next = pinch();
      view.current = {
        ...current,
        x: current.x - (next.center.x - g.center.x) / current.scale,
        y: current.y + (next.center.y - g.center.y) / current.scale,
      };
      zoomAt(next.center, next.distance / (g.distance || 1));
      gesture.current = { kind: 'pinch', ...next };
    }
    redraw();
  };

  // cancelled: taken by the system, not lifted
  const pointerUp = (id: number, cancelled: boolean) => {
    if (!pointers.current.delete(id)) {
      return;
    }
    const g = gesture.current;
    if (g?.kind === 'place' && g.pointerId === id) {
      const placed = preview.current;
      preview.current = null;
      gesture.current = null;
      if (!cancelled && placed) {
        publish(g.tool, placed.pose);
        setTool(null);
      }
    } else if (pointers.current.size === 1) {
      // From a pinch back to a pan with the finger left
      gesture.current = { kind: 'pan' };
    } else if (pointers.current.size === 0) {
      gesture.current = null;
    }
    redraw();
  };

  const robotPose = robot?.transform;
  let readout: NavigationReadout;
  if (!mapFrame || !config.robotFrame.trim()) {
    readout = { text: 'Set the TF frames in edit mode', state: 'error' };
  } else if (robotPose) {
    const stale = robot.ageMs > STALE_MS;
    readout = { text: `${describePose(robotPose)}${stale ? '  (stale)' : ''}`, state: stale ? 'stale' : 'live' };
  } else {
    readout = { text: robot?.error ?? 'Locating the robot…', state: 'error' };
  }

  return {
    // Why there is no map
    missing: mapStatus.state === 'streaming' ? null : { text: mapStatus.message, error: mapStatus.state === 'error' },
    problems: (['scan', 'footprint'] as const).flatMap((kind) => overlayErrors[kind] ?? []),
    readout,
    tool,
    // Again: none
    toggleTool: (kind: Tool) => setTool((current) => (current === kind ? null : kind)),
    dropTool,
    fit: () => {
      setFollow(false);
      fit();
    },
    follow,
    canFollow: Boolean(robotPose),
    toggleFollow: () => setFollow((on) => !on),
    zoomAt,
    pointerDown,
    pointerMove,
    pointerUp,
  };
}

export const navigation: WidgetBase<NavigationConfig> = {
  type: 'navigation',
  name: 'Navigation',
  description: 'The map, the costmaps and the robot on them; set its pose and send it goals.',
  icon: MapIcon,
  defaultSize: { w: 8, h: 6 },
  minSize: { w: 3, h: 3 },
  properties: [
    {
      key: 'mapTopic',
      label: 'Map topic',
      kind: 'topic',
      default: '/map',
      topicTypes: ['nav_msgs/msg/OccupancyGrid'],
    },
    { key: 'showGlobalCostmap', label: 'Show the global costmap', kind: 'boolean', default: false },
    {
      key: 'globalCostmapTopic',
      label: 'Global costmap topic',
      kind: 'topic',
      default: '/global_costmap/costmap',
      topicTypes: ['nav_msgs/msg/OccupancyGrid'],
      visible: (config) => config.showGlobalCostmap,
    },
    { key: 'showLocalCostmap', label: 'Show the local costmap', kind: 'boolean', default: true },
    {
      key: 'localCostmapTopic',
      label: 'Local costmap topic',
      kind: 'topic',
      default: '/local_costmap/costmap',
      topicTypes: ['nav_msgs/msg/OccupancyGrid'],
      visible: (config) => config.showLocalCostmap,
    },
    { key: 'showPlan', label: 'Show the planned path', kind: 'boolean', default: true },
    {
      key: 'planTopic',
      label: 'Plan topic',
      kind: 'topic',
      default: '/plan',
      topicTypes: ['nav_msgs/msg/Path'],
      help: 'nav_msgs/Path: Nav2’s planner publishes its plan on /plan',
      visible: (config) => config.showPlan,
    },
    { key: 'showScan', label: 'Show the laser scan', kind: 'boolean', default: true },
    {
      key: 'scanTopic',
      label: 'Scan topic',
      kind: 'topic',
      default: '/scan',
      topicTypes: ['sensor_msgs/msg/LaserScan'],
      help: 'sensor_msgs/LaserScan, drawn where TF puts it: its points fall on the map’s walls when the robot is localized',
      visible: (config) => config.showScan,
    },
    { key: 'showFootprint', label: 'Show the footprint', kind: 'boolean', default: true },
    {
      key: 'footprintTopic',
      label: 'Footprint topic',
      kind: 'topic',
      default: '/local_costmap/published_footprint',
      topicTypes: ['geometry_msgs/msg/PolygonStamped'],
      help: 'geometry_msgs/PolygonStamped: the footprint Nav2’s costmaps use, which they publish on <costmap>/published_footprint. The robot is drawn with it instead of a circle',
      visible: (config) => config.showFootprint,
    },
    {
      key: 'goalTopic',
      label: 'Goal topic',
      kind: 'topic',
      default: '/goal_pose',
      topicTypes: ['geometry_msgs/msg/PoseStamped'],
      help: 'geometry_msgs/PoseStamped, which Nav2’s bt_navigator follows',
    },
    {
      key: 'poseTopic',
      label: 'Pose estimate topic',
      kind: 'topic',
      default: '/initialpose',
      topicTypes: ['geometry_msgs/msg/PoseWithCovarianceStamped'],
      help: 'geometry_msgs/PoseWithCovarianceStamped, which AMCL starts from',
    },
    {
      key: 'mapFrame',
      label: 'Map frame',
      kind: 'string',
      default: 'map',
      help: 'The frame the map is drawn in, and the goals and poses are set in',
    },
    {
      key: 'robotFrame',
      label: 'Robot frame',
      kind: 'string',
      default: 'base_footprint',
      help: 'Where the robot is, from TF',
    },
  ],
};
