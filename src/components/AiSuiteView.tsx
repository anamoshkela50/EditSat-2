import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  Binary,
  Compass,
  Download,
  Image as ImageIcon,
  Loader2,
  MessageSquare,
  Palette,
  Sparkles,
  Stethoscope,
  Upload,
  Wrench,
} from 'lucide-react';
import type { Channel, ParsedDataset, Satellite } from '../types';
import { detectFileDiagnostics } from '../lib/receiverParser';
import { computeCrc32 } from '../lib/receiverExporter';
import { triggerDownload } from '../lib/utils';
import { AiAssistantChat } from './AiAssistantChat';

interface AiSuiteViewProps {
  activeDataset: ParsedDataset | null;
  activeSatellites: Satellite[];
  activeChannels: Channel[];
  notify: (msg: string, tone?: 'success' | 'error' | 'info') => void;
}

type AiSubTool = 'assistant' | 'firmware_mod' | 'diagnose' | 'dish' | 'bootlogo' | 'hex_id';

const SAT_LONGITUDES = [
  { label: 'Nilesat 7.0°W', lon: -7.0 },
  { label: 'Amos 4.0°W', lon: -4.0 },
  { label: 'Thor 0.8°W', lon: -0.8 },
  { label: 'Eutelsat 3.0°E', lon: 3.0 },
  { label: 'Hotbird 13.0°E', lon: 13.0 },
  { label: 'Eutelsat 16.0°E', lon: 16.0 },
  { label: 'Astra 19.2°E', lon: 19.2 },
  { label: "Es'hailSat 25.5°E", lon: 25.5 },
  { label: 'Badr / Arabsat 26.0°E', lon: 26.0 },
  { label: 'Turksat 42.0°E', lon: 42.0 },
  { label: 'Yahsat 52.5°E', lon: 52.5 },
];

export const AiSuiteView: React.FC<AiSuiteViewProps> = ({
  activeDataset,
  activeSatellites,
  activeChannels,
  notify,
}) => {
  const [tool, setTool] = useState<AiSubTool>('assistant');

  // 1. Diagnostics state
  const [diagLoading, setDiagLoading] = useState(false);
  const [aiDiag, setAiDiag] = useState<{
    identifiedDevice: string;
    formatAssessment: string;
    healthScore: number;
    issues: Array<{ severity: string; title: string; suggestion: string }>;
    preSaveTips: string[];
  } | null>(null);

  const localDiag = useMemo(
    () => detectFileDiagnostics(activeDataset?.detectedFormat || 'مساحة العمل الحالية', activeSatellites, activeChannels),
    [activeDataset, activeSatellites, activeChannels]
  );

  const runAiDiagnosis = async () => {
    if (activeChannels.length === 0) {
      notify('ارفع ملف قنوات أولاً لتشغيل التحليل الذكي.', 'info');
      return;
    }
    setDiagLoading(true);
    try {
      const res = await fetch('/api/ai/analyze-file', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          fileName: activeDataset?.fileName || 'workspace.xml',
          detectedFormat: activeDataset?.detectedFormat || 'غير محدد',
          stats: {
            channelCount: localDiag.channelCount,
            tvCount: localDiag.tvCount,
            radioCount: localDiag.radioCount,
            satelliteCount: localDiag.satelliteCount,
            uniqueTpCount: localDiag.uniqueTpCount,
            missingTpCount: localDiag.missingTpCount,
            duplicateNameCount: localDiag.duplicateNameCount,
          },
          sampleSatellites: activeSatellites.slice(0, 15).map((s) => s.name),
          sampleChannels: activeChannels.slice(0, 40).map((c) => `${c.name} (${c.frequency}/${c.polar})`),
          localIssues: localDiag.issues,
        }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'تعذر التحليل الذكي.');
      setAiDiag(data);
      notify('اكتمل تحليل الملف واقتراحات التحسين.', 'success');
    } catch (err) {
      notify(err instanceof Error ? err.message : 'فشل التحليل الذكي.', 'error');
    } finally {
      setDiagLoading(false);
    }
  };

  // Live phone hardware compass state (AbsoluteOrientationSensor + tilt-compensated DeviceOrientation + Magnetometer fusion)
  const [liveCompassActive, setLiveCompassActive] = useState(false);
  const [deviceHeading, setDeviceHeading] = useState<number | null>(null);
  const [compassBlocked, setCompassBlocked] = useState(false);
  const [compassErrorMsg, setCompassErrorMsg] = useState('');
  const [compassSourceLabel, setCompassSourceLabel] = useState('');
  const [compassNeedsIosTap, setCompassNeedsIosTap] = useState(false);
  const smoothDialRef = useRef<number>(0);
  const hasFilteredRef = useRef<boolean>(false);
  const absHandlerRef = useRef<((e: DeviceOrientationEvent) => void) | null>(null);
  const relHandlerRef = useRef<((e: DeviceOrientationEvent) => void) | null>(null);
  const oriSensorRef = useRef<{ stop?: () => void } | null>(null);
  const magSensorRef = useRef<{ stop?: () => void } | null>(null);
  const accSensorRef = useRef<{ stop?: () => void } | null>(null);
  const accVecRef = useRef<[number, number, number] | null>(null);
  const fallbackTimerRef = useRef<number | null>(null);
  const gotLiveRef = useRef<boolean>(false);
  const gotAbsoluteRef = useRef<boolean>(false);
  const compassSvgRef = useRef<SVGSVGElement | null>(null);

  const isInIframe =
    typeof window !== 'undefined' &&
    (() => {
      try {
        return window.self !== window.top;
      } catch {
        return true;
      }
    })();

  const cleanupCompassSources = () => {
    if (fallbackTimerRef.current !== null) {
      window.clearTimeout(fallbackTimerRef.current);
      fallbackTimerRef.current = null;
    }
    for (const ref of [oriSensorRef, magSensorRef, accSensorRef]) {
      if (ref.current) {
        try {
          ref.current.stop?.();
        } catch {
          // ignore stop errors
        }
        ref.current = null;
      }
    }
    accVecRef.current = null;
    if (absHandlerRef.current) {
      window.removeEventListener('deviceorientationabsolute', absHandlerRef.current as EventListener, true);
      absHandlerRef.current = null;
    }
    if (relHandlerRef.current) {
      window.removeEventListener('deviceorientation', relHandlerRef.current, true);
      relHandlerRef.current = null;
    }
  };

  const stopLiveCompass = () => {
    cleanupCompassSources();
    gotLiveRef.current = false;
    gotAbsoluteRef.current = false;
    hasFilteredRef.current = false;
    setLiveCompassActive(false);
    setCompassBlocked(false);
    setCompassErrorMsg('');
    setCompassSourceLabel('');
  };

  const getScreenAngleRad = (): number => {
    const deg =
      typeof screen !== 'undefined' && screen.orientation && typeof screen.orientation.angle === 'number'
        ? screen.orientation.angle
        : typeof (window as unknown as { orientation?: number }).orientation === 'number'
        ? Number((window as unknown as { orientation?: number }).orientation)
        : 0;
    return (deg * Math.PI) / 180;
  };

  const applyHeadingReading = (rawHeading: number, label: string) => {
    if (!Number.isFinite(rawHeading)) return;
    const normalized = ((rawHeading % 360) + 360) % 360;
    if (!hasFilteredRef.current) {
      smoothDialRef.current = normalized;
      hasFilteredRef.current = true;
      setDeviceHeading(normalized);
    } else {
      const prev = smoothDialRef.current;
      const prevNorm = ((prev % 360) + 360) % 360;
      let delta = normalized - prevNorm;
      if (delta > 180) delta -= 360;
      if (delta < -180) delta += 360;
      // Low-pass filter for jitter-free real magnetometer tracking
      const next = prev + delta * 0.24;
      smoothDialRef.current = next;
      setDeviceHeading(((next % 360) + 360) % 360);
    }
    gotLiveRef.current = true;
    setCompassBlocked(false);
    setCompassErrorMsg('');
    setCompassSourceLabel(label);
  };

  // Tilt-compensated compass heading from W3C Z-X'-Y'' rotation matrix (works flat AND upright!)
  const computeHeadingFromMatrix = (
    r00: number, r01: number, r02: number,
    r10: number, r11: number, r12: number,
    r22: number
  ): number | null => {
    // When phone is held upright pointing the top/back camera toward the horizon, use back axis -Z;
    // when phone lies flatter in hand, use screen-up axis +Y. Blend smoothly by tilting angle.
    const upright = Math.abs(r22) < 0.65;
    const vx = upright ? -r02 : r01;
    const vy = upright ? -r12 : r11;
    if (Math.hypot(vx, vy) < 1e-4) {
      // Fallback to +X if edge cases occur
      const fx = r00;
      const fy = r10;
      if (Math.hypot(fx, fy) < 1e-4) return null;
      const deg = ((Math.atan2(fx, fy) * 180) / Math.PI - 90 + (getScreenAngleRad() * 180) / Math.PI + 360) % 360;
      return deg;
    }
    // ENU world frame: +X = East, +Y = North -> clockwise azimuth from North is atan2(East, North)
    const screenDeg = (getScreenAngleRad() * 180) / Math.PI;
    const azDeg = (Math.atan2(vx, vy) * 180) / Math.PI;
    return ((azDeg + screenDeg) % 360 + 360) % 360;
  };

  const readHeadingFromEvent = (event: DeviceOrientationEvent): number | null => {
    const ext = event as unknown as { webkitCompassHeading?: number; absolute?: boolean };
    if (typeof ext.webkitCompassHeading === 'number' && Number.isFinite(ext.webkitCompassHeading) && ext.webkitCompassHeading >= 0) {
      return ext.webkitCompassHeading;
    }
    if (typeof event.alpha !== 'number' || !Number.isFinite(event.alpha)) return null;
    const beta = typeof event.beta === 'number' && Number.isFinite(event.beta) ? event.beta : 0;
    const gamma = typeof event.gamma === 'number' && Number.isFinite(event.gamma) ? event.gamma : 0;

    // W3C DeviceOrientation Euler Z(alpha)-X'(beta)-Y''(gamma) rotation matrix
    const deg2rad = Math.PI / 180;
    const z = event.alpha * deg2rad;
    const x = beta * deg2rad;
    const y = gamma * deg2rad;
    const cX = Math.cos(x);
    const cY = Math.cos(y);
    const cZ = Math.cos(z);
    const sX = Math.sin(x);
    const sY = Math.sin(y);
    const sZ = Math.sin(z);

    const r00 = cZ * cY - sZ * sX * sY;
    const r01 = -cX * sZ;
    const r02 = cY * sZ * sX + cZ * sY;
    const r10 = cY * sZ + cZ * sX * sY;
    const r11 = cZ * cX;
    const r12 = sZ * sY - cZ * cY * sX;
    const r22 = cX * cY;
    return computeHeadingFromMatrix(r00, r01, r02, r10, r11, r12, r22);
  };

  const readHeadingFromQuaternion = (q: number[]): number | null => {
    if (!q || q.length < 4) return null;
    const [x, y, z, w] = q;
    const r00 = 1 - 2 * (y * y + z * z);
    const r01 = 2 * (x * y - w * z);
    const r02 = 2 * (x * z + w * y);
    const r10 = 2 * (x * y + w * z);
    const r11 = 1 - 2 * (x * x + z * z);
    const r12 = 2 * (y * z - w * x);
    const r22 = 1 - 2 * (x * x + y * y);
    return computeHeadingFromMatrix(r00, r01, r02, r10, r11, r12, r22);
  };

  // Tilt-compensated heading directly from Magnetometer + Accelerometer vectors (Engine 4)
  const readHeadingFromMagAcc = (
    m: [number, number, number],
    a: [number, number, number]
  ): number | null => {
    const [ax, ay, az] = a;
    const [mx, my, mz] = m;
    const aNorm = Math.hypot(ax, ay, az);
    const mNorm = Math.hypot(mx, my, mz);
    if (aNorm < 1e-3 || mNorm < 1e-3) return null;
    // East = M x A
    const ex = my * az - mz * ay;
    const ey = mz * ax - mx * az;
    const ez = mx * ay - my * ax;
    const eNorm = Math.hypot(ex, ey, ez);
    if (eNorm < 1e-3) return null;
    const exu = ex / eNorm;
    const eyu = ey / eNorm;
    const ezu = ez / eNorm;
    const axu = ax / aNorm;
    const ayu = ay / aNorm;
    const azu = az / aNorm;
    // North = A x East
    const nx = ayu * ezu - azu * eyu;
    const ny = azu * exu - axu * ezu;
    const nz = axu * eyu - ayu * exu;
    const upright = Math.abs(azu) < 0.65;
    const vx = upright ? -ezu : eyu;
    const vy = upright ? -nz : ny;
    if (Math.hypot(vx, vy) < 1e-4) return null;
    const screenDeg = (getScreenAngleRad() * 180) / Math.PI;
    return ((Math.atan2(vx, vy) * 180) / Math.PI + screenDeg + 360) % 360;
  };

  const startLiveCompass = async (fromUserTap = false) => {
    cleanupCompassSources();
    gotLiveRef.current = false;
    gotAbsoluteRef.current = false;
    hasFilteredRef.current = false;
    setCompassBlocked(false);
    setCompassErrorMsg('');
    setCompassSourceLabel('');
    setCompassNeedsIosTap(false);

    // On iOS 13+, requestPermission must be triggered by a user tap gesture
    try {
      const devOri =
        typeof window !== 'undefined' && 'DeviceOrientationEvent' in window
          ? (DeviceOrientationEvent as unknown as {
              requestPermission?: () => Promise<'granted' | 'denied'>;
            })
          : null;
      if (devOri && typeof devOri.requestPermission === 'function') {
        if (!fromUserTap) {
          setLiveCompassActive(true);
          setCompassNeedsIosTap(true);
          return;
        }
        const res = await devOri.requestPermission();
        if (res !== 'granted') {
          setLiveCompassActive(true);
          setCompassBlocked(true);
          setCompassErrorMsg('يرجى السماح بصلاحية الحركة والاتجاه من إعدادات المتصفح لربط البوصلة بمستشعر الهاتف.');
          return;
        }
      }
    } catch {
      // Continue trying Android/W3C sensor engines
    }

    let startedAnySensor = false;

    // Engine 1: W3C AbsoluteOrientationSensor (Android Chrome fused magnetometer+gyro+accel)
    try {
      const SensorCtor = (window as unknown as {
        AbsoluteOrientationSensor?: new (opts: { frequency: number; referenceFrame: string }) => {
          quaternion?: number[];
          addEventListener: (ev: string, fn: (e?: any) => void) => void;
          start: () => void;
          stop: () => void;
        };
      }).AbsoluteOrientationSensor;
      if (typeof SensorCtor === 'function') {
        const sensor = new SensorCtor({ frequency: 20, referenceFrame: 'device' });
        sensor.addEventListener('reading', () => {
          if (!sensor.quaternion) return;
          const h = readHeadingFromQuaternion(sensor.quaternion);
          if (h === null) return;
          gotAbsoluteRef.current = true;
          applyHeadingReading(h, 'مستشعر الهاتف المغناطيسي');
        });
        sensor.addEventListener('error', () => {
          // Proceed with DeviceOrientation / Magnetometer engines
        });
        sensor.start();
        oriSensorRef.current = sensor;
        startedAnySensor = true;
      }
    } catch {
      // Blocked or unavailable — proceed to next engines
    }

    // Engine 2 & 3: deviceorientationabsolute + deviceorientation (iOS webkitCompassHeading + Android absolute/relative)
    if (typeof window !== 'undefined' && 'DeviceOrientationEvent' in window) {
      startedAnySensor = true;

      const handleAbs = (event: DeviceOrientationEvent) => {
        if (oriSensorRef.current && gotAbsoluteRef.current && gotLiveRef.current) return;
        const h = readHeadingFromEvent(event);
        if (h === null) return;
        gotAbsoluteRef.current = true;
        if (relHandlerRef.current) {
          window.removeEventListener('deviceorientation', relHandlerRef.current, true);
          relHandlerRef.current = null;
        }
        applyHeadingReading(h, 'بوصلة الهاتف الحقيقية');
      };

      const handleRel = (event: DeviceOrientationEvent) => {
        if (gotAbsoluteRef.current) return;
        const ext = event as unknown as { webkitCompassHeading?: number; absolute?: boolean };
        if (typeof ext.webkitCompassHeading === 'number' || ext.absolute === true) {
          const h = readHeadingFromEvent(event);
          if (h !== null) {
            gotAbsoluteRef.current = true;
            applyHeadingReading(h, 'بوصلة الهاتف الحقيقية');
          }
          return;
        }
        if (typeof event.alpha === 'number' && Number.isFinite(event.alpha)) {
          const h = readHeadingFromEvent(event);
          if (h !== null) applyHeadingReading(h, 'مستشعر الاتجاه النسبي');
        }
      };

      absHandlerRef.current = handleAbs;
      window.addEventListener('deviceorientationabsolute', handleAbs as EventListener, true);

      relHandlerRef.current = handleRel;
      window.addEventListener('deviceorientation', handleRel, true);
    }

    // Engine 4: Raw Magnetometer + Accelerometer fusion fallback
    try {
      const win = window as unknown as {
        Magnetometer?: new (opts: { frequency: number }) => {
          x?: number; y?: number; z?: number;
          addEventListener: (ev: string, fn: () => void) => void;
          start: () => void; stop: () => void;
        };
        Accelerometer?: new (opts: { frequency: number }) => {
          x?: number; y?: number; z?: number;
          addEventListener: (ev: string, fn: () => void) => void;
          start: () => void; stop: () => void;
        };
      };
      if (typeof win.Magnetometer === 'function' && typeof win.Accelerometer === 'function') {
        const acc = new win.Accelerometer({ frequency: 20 });
        acc.addEventListener('reading', () => {
          if (typeof acc.x === 'number' && typeof acc.y === 'number' && typeof acc.z === 'number') {
            accVecRef.current = [acc.x, acc.y, acc.z];
          }
        });
        acc.start();
        accSensorRef.current = acc;

        const mag = new win.Magnetometer({ frequency: 20 });
        mag.addEventListener('reading', () => {
          if (gotAbsoluteRef.current) return;
          if (
            accVecRef.current &&
            typeof mag.x === 'number' &&
            typeof mag.y === 'number' &&
            typeof mag.z === 'number'
          ) {
            const h = readHeadingFromMagAcc([mag.x, mag.y, mag.z], accVecRef.current);
            if (h !== null) applyHeadingReading(h, 'مستشعر المغناطيس');
          }
        });
        mag.start();
        magSensorRef.current = mag;
        startedAnySensor = true;
      }
    } catch {
      // Optional engine unsupported
    }

    setLiveCompassActive(true);

    if (!startedAnySensor) {
      setCompassBlocked(true);
      setCompassErrorMsg('هذا المتصفح لا يدعم قراءة بوصلة الهاتف. افتح التطبيق من متصفح الهاتف مباشرة (Chrome / Safari).');
      return;
    }

    fallbackTimerRef.current = window.setTimeout(() => {
      if (!gotLiveRef.current) {
        setCompassBlocked(true);
        setCompassErrorMsg(
          isInIframe
            ? 'المتصفح يمنع مستشعر البوصلة داخل نافذة المعاينة. اضغط "فتح خارج الإطار" لربط البوصلة مباشرة ببوصلة هاتفك.'
            : 'لم تصل قراءة من مستشعر البوصلة بعد. تأكد من فتح الصفحة على هاتف مزوّد ببوصلة وحرّكه على شكل رقم 8 للمعايرة.'
        );
      }
    }, 3000);
  };

  // Automatically connect to phone hardware compass immediately when Dish Compass opens
  useEffect(() => {
    if (tool === 'dish') {
      void startLiveCompass(false);
    } else {
      stopLiveCompass();
    }
    return () => {
      cleanupCompassSources();
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [tool]);

  // 2b. Universal Firmware Studio state (works with ANY receiver firmware)
  const [fwBytes, setFwBytes] = useState<Uint8Array | null>(null);
  const [fwName, setFwName] = useState('');
  const [fwSecondBytes, setFwSecondBytes] = useState<Uint8Array | null>(null);
  const [fwSecondName, setFwSecondName] = useState('');
  const [fwDeviceInput, setFwDeviceInput] = useState('');
  const [fwTaskInput, setFwTaskInput] = useState('تغيير لوجو الإقلاع وشكل القائمة ونقل ملف القنوات');
  const [fwGuideLoading, setFwGuideLoading] = useState(false);
  const [fwGuideText, setFwGuideText] = useState('');
  const [selectedLogoSlotIdx, setSelectedLogoSlotIdx] = useState<number>(0);
  const [replacementLogoFile, setReplacementLogoFile] = useState<File | null>(null);
  const [replacementLogoPreview, setReplacementLogoPreview] = useState<string | null>(null);
  const [skinPrimary, setSkinPrimary] = useState('#0B57D0');
  const [skinBg, setSkinBg] = useState('#0B1220');
  const [skinText, setSkinText] = useState('#F8FAFC');
  const [skinAccent, setSkinAccent] = useState('#F5B841');
  const [xferStart, setXferStart] = useState('0');
  const [xferLength, setXferLength] = useState('65536');

  const fwAnalysis = useMemo(() => {
    if (!fwBytes) return null;
    const crc = computeCrc32(fwBytes);
    const asciiHead = Array.from(fwBytes.subarray(0, 256))
      .map((b) => (b >= 32 && b <= 126 ? String.fromCharCode(b) : '.'))
      .join('');
    const isZip = fwBytes[0] === 0x50 && fwBytes[1] === 0x4b && fwBytes[2] === 0x03 && fwBytes[3] === 0x04;
    const isRar = fwBytes[0] === 0x52 && fwBytes[1] === 0x61 && fwBytes[2] === 0x72 && fwBytes[3] === 0x21;
    let chipsetGuess = 'عام';
    if (/Sunplus|SPHE/i.test(asciiHead)) chipsetGuess = 'Sunplus (SPHE)';
    else if (/GX\d{4}|NationalChip/i.test(asciiHead)) chipsetGuess = 'GX / NationalChip';
    else if (/ALi|M35|M36/i.test(asciiHead)) chipsetGuess = 'ALi Corp';
    else if (isZip || isRar) chipsetGuess = 'أرشيف مضغوط (ZIP/RAR)';
    else if (/Enigma|eDVB/i.test(asciiHead)) chipsetGuess = 'Enigma2';

    // Scan real embedded JPEG (FF D8 FF ... FF D9) slots up to 8 MB
    const jpegSlots: Array<{ index: number; offset: number; end: number; size: number; url: string }> = [];
    const scanCap = Math.min(fwBytes.length, 8 * 1024 * 1024);
    let i = 0;
    while (i < scanCap - 4 && jpegSlots.length < 12) {
      if (fwBytes[i] === 0xff && fwBytes[i + 1] === 0xd8 && fwBytes[i + 2] === 0xff) {
        let j = i + 4;
        const maxEnd = Math.min(fwBytes.length - 1, i + 900 * 1024);
        let foundEnd = -1;
        while (j < maxEnd) {
          if (fwBytes[j] === 0xff && fwBytes[j + 1] === 0xd9) {
            foundEnd = j + 2;
            break;
          }
          j++;
        }
        if (foundEnd > i + 4096) {
          const size = foundEnd - i;
          jpegSlots.push({ index: jpegSlots.length, offset: i, end: foundEnd, size, url: '' });
          i = foundEnd;
          continue;
        }
      }
      i++;
    }

    return { crc, size: fwBytes.length, chipsetGuess, jpegSlots };
  }, [fwBytes]);

  const handleLoadFirmware = async (file: File | undefined, isTarget = false) => {
    if (!file) return;
    const buf = new Uint8Array(await file.arrayBuffer());
    if (isTarget) {
      setFwSecondBytes(buf);
      setFwSecondName(file.name);
      notify(`تم تحميل السوفت الهدف: ${file.name} (${Math.round(buf.length / 1024)} ك.ب).`, 'success');
    } else {
      setFwBytes(buf);
      setFwName(file.name);
      setSelectedLogoSlotIdx(0);
      notify(`تم فحص السوفت: ${file.name} (${Math.round(buf.length / 1024)} ك.ب).`, 'success');
    }
  };

  const handlePickReplacementLogo = (file: File | undefined) => {
    if (!file) return;
    setReplacementLogoFile(file);
    const reader = new FileReader();
    reader.onload = () => setReplacementLogoPreview(String(reader.result || ''));
    reader.readAsDataURL(file);
  };

  const handlePatchFirmwareLogo = () => {
    if (!fwBytes || !fwAnalysis || fwAnalysis.jpegSlots.length === 0) {
      notify('لم يتم العثور على شريحة لوجو JPEG داخل هذا السوفت.', 'error');
      return;
    }
    const slot = fwAnalysis.jpegSlots[selectedLogoSlotIdx];
    if (!slot || !replacementLogoPreview) {
      notify('اختر صورة بديلة أولاً.', 'info');
      return;
    }
    const img = new Image();
    img.onload = () => {
      const canvas = document.createElement('canvas');
      canvas.width = 1280;
      canvas.height = 720;
      const ctx = canvas.getContext('2d');
      if (!ctx) return;
      ctx.fillStyle = '#000000';
      ctx.fillRect(0, 0, canvas.width, canvas.height);
      const scale = Math.max(canvas.width / img.width, canvas.height / img.height);
      ctx.drawImage(
        img,
        (canvas.width - img.width * scale) / 2,
        (canvas.height - img.height * scale) / 2,
        img.width * scale,
        img.height * scale
      );

      // Iteratively reduce JPEG quality so the replacement fits safely inside original slot!
      const tryEncode = (q: number) => {
        canvas.toBlob(
          async (blob) => {
            if (!blob) return;
            const repBytes = new Uint8Array(await blob.arrayBuffer());
            if (repBytes.length > slot.size && q > 0.25) {
              tryEncode(Number((q - 0.12).toFixed(2)));
              return;
            }
            if (repBytes.length > slot.size) {
              notify(
                `حجم الصورة (${Math.round(repBytes.length / 1024)} ك.ب) أكبر من الشريحة (${Math.round(slot.size / 1024)} ك.ب). استخدم صورة أبسط.`,
                'error'
              );
              return;
            }
            const patched = new Uint8Array(fwBytes);
            patched.set(repBytes, slot.offset);
            // Safely pad leftover bytes with 0xFF so total firmware length stays identical
            for (let k = slot.offset + repBytes.length; k < slot.end; k++) {
              patched[k] = 0xff;
            }
            const newCrc = computeCrc32(patched);
            triggerDownload(
              new Blob([patched], { type: 'application/octet-stream' }),
              `${(fwName || 'firmware').replace(/\.[^.]+$/, '')}_logo_patched.bin`
            );
            notify(
              `تم استبدال اللوجو بأمان (${Math.round(repBytes.length / 1024)}/${Math.round(slot.size / 1024)} ك.ب) · CRC32: ${newCrc}`,
              'success'
            );
          },
          'image/jpeg',
          q
        );
      };
      tryEncode(0.86);
    };
    img.src = replacementLogoPreview;
  };

  const handleTransferFirmwareRegion = () => {
    if (!fwBytes || !fwSecondBytes) {
      notify('ارفع السوفت المصدر والسوفت الهدف معاً أولاً.', 'info');
      return;
    }
    const start = Number(xferStart);
    const len = Number(xferLength);
    if (!Number.isInteger(start) || !Number.isInteger(len) || start < 0 || len <= 0) {
      notify('أدخل موضع بداية وطول صحيحين بالبايت.', 'error');
      return;
    }
    if (start + len > fwBytes.length || start + len > fwSecondBytes.length) {
      notify('النطاق المحدد يتجاوز حجم أحد الملفين.', 'error');
      return;
    }
    const out = new Uint8Array(fwSecondBytes);
    out.set(fwBytes.subarray(start, start + len), start);
    const crc = computeCrc32(out);
    triggerDownload(
      new Blob([out], { type: 'application/octet-stream' }),
      `${(fwSecondName || 'target').replace(/\.[^.]+$/, '')}_merged_region.bin`
    );
    notify(`تم نقل ${len.toLocaleString()} بايت وتنزيل نسخة جديدة · CRC32: ${crc}`, 'success');
  };

  const handleGenerateFwGuide = async () => {
    setFwGuideLoading(true);
    try {
      const info = fwAnalysis
        ? `الملف: ${fwName} · الحجم: ${fwAnalysis.size} بايت · المعالج المرجّح: ${fwAnalysis.chipsetGuess} · CRC32: ${fwAnalysis.crc} · صور JPEG مكتشفة: ${fwAnalysis.jpegSlots.length}`
        : '';
      const res = await fetch('/api/ai/firmware-guide', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          device: fwDeviceInput.trim(),
          task: fwTaskInput.trim(),
          fileInfo: info,
        }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'تعذر إنشاء الدليل.');
      setFwGuideText(String(data.guide || ''));
      notify('تم تجهيز خطوات تعديل السوفت بنجاح.', 'success');
    } catch (err) {
      notify(err instanceof Error ? err.message : 'فشل الاتصال بخدمة الذكاء الاصطناعي.', 'error');
    } finally {
      setFwGuideLoading(false);
    }
  };

  const handleExportSkinTheme = () => {
    const theme = {
      name: 'EditSat Custom Receiver Menu Theme',
      device: fwDeviceInput.trim() || 'Universal',
      colors: {
        primary: skinPrimary,
        background: skinBg,
        text: skinText,
        accent: skinAccent,
      },
      enigma2ColorsXml: `<colors>\n  <color name="primary" value="#00${skinPrimary.slice(1)}" />\n  <color name="background" value="#10${skinBg.slice(1)}" />\n  <color name="foreground" value="#00${skinText.slice(1)}" />\n  <color name="accent" value="#00${skinAccent.slice(1)}" />\n</colors>`,
      exportedAt: new Date().toISOString(),
    };
    triggerDownload(
      new Blob([JSON.stringify(theme, null, 2)], { type: 'application/json;charset=utf-8' }),
      'editsat_menu_skin_palette.json'
    );
    notify('تم تصدير ألوان وإعدادات القائمة بنجاح.', 'success');
  };

  // 3. Dish Alignment Calculator + Multi-Satellite Right-Angle Compass
  const [lat, setLat] = useState('30.0444'); // Cairo default
  const [lon, setLon] = useState('31.2357');
  const [satLon, setSatLon] = useState(-7.0);

  const computeAnglesForSat = (userLatStr: string, userLonStr: string, targetSatLon: number) => {
    const userLat = Number(userLatStr);
    const userLon = Number(userLonStr);
    const phi = (userLat * Math.PI) / 180;
    const dLon = ((targetSatLon - userLon) * Math.PI) / 180;
    if (!Number.isFinite(phi) || !Number.isFinite(dLon)) return null;

    const rRatio = 42164 / 6378;
    const cosGamma = Math.cos(phi) * Math.cos(dLon);
    const elevationRad = Math.atan((cosGamma - 1 / rRatio) / Math.sqrt(Math.max(1e-9, 1 - cosGamma * cosGamma)));
    const azRad = Math.atan2(-Math.sin(dLon), Math.tan(phi));
    let azimuth = (azRad * 180) / Math.PI;
    if (userLat >= 0) azimuth = 180 - azimuth;
    azimuth = ((azimuth % 360) + 360) % 360;
    const skewRad = Math.atan2(Math.sin(dLon), Math.tan(phi));
    return {
      elevationNum: (elevationRad * 180) / Math.PI,
      azimuthNum: azimuth,
      skewNum: (skewRad * 180) / Math.PI,
      elevation: ((elevationRad * 180) / Math.PI).toFixed(1),
      azimuth: azimuth.toFixed(1),
      skew: ((skewRad * 180) / Math.PI).toFixed(1),
    };
  };

  const dishAngles = useMemo(() => computeAnglesForSat(lat, lon, satLon), [lat, lon, satLon]);

  const compassSats = useMemo(() => {
    return SAT_LONGITUDES.map((s) => {
      const a = computeAnglesForSat(lat, lon, s.lon);
      if (!a) return null;
      return { ...s, short: s.label.split(' ')[0], ...a };
    }).filter((x): x is NonNullable<typeof x> => Boolean(x));
  }, [lat, lon]);

  // 4. Sunplus / GX Boot Logo Converter (HTML5 Canvas)
  const [logoSrc, setLogoSrc] = useState<string | null>(null);
  const [logoSize, setLogoSize] = useState<'1280x720' | '720x576'>('1280x720');
  const [logoQuality, setLogoQuality] = useState(0.9);
  const canvasRef = useRef<HTMLCanvasElement | null>(null);

  const handlePickLogo = (file: File | undefined) => {
    if (!file) return;
    const reader = new FileReader();
    reader.onload = () => setLogoSrc(String(reader.result || ''));
    reader.readAsDataURL(file);
  };

  const exportLogo = (format: 'jpeg' | 'png') => {
    if (!logoSrc) {
      notify('اختر صورة أولاً لتحويلها إلى خلفية إقلاع.', 'info');
      return;
    }
    const img = new Image();
    img.onload = () => {
      const [w, h] = logoSize === '1280x720' ? [1280, 720] : [720, 576];
      const canvas = canvasRef.current || document.createElement('canvas');
      canvas.width = w;
      canvas.height = h;
      const ctx = canvas.getContext('2d');
      if (!ctx) return;
      ctx.fillStyle = '#000000';
      ctx.fillRect(0, 0, w, h);
      const scale = Math.max(w / img.width, h / img.height);
      const dw = img.width * scale;
      const dh = img.height * scale;
      ctx.drawImage(img, (w - dw) / 2, (h - dh) / 2, dw, dh);
      canvas.toBlob(
        (blob) => {
          if (!blob) return;
          triggerDownload(blob, `boot_logo_${logoSize}.${format === 'jpeg' ? 'jpg' : 'png'}`);
          notify(`تم تصدير صورة الإقلاع بدقة ${logoSize} (${Math.round(blob.size / 1024)} ك.ب).`, 'success');
        },
        format === 'jpeg' ? 'image/jpeg' : 'image/png',
        logoQuality
      );
    };
    img.src = logoSrc;
  };

  // 5. ALi / GX / Sunplus Binary Header & ID Inspector
  const [hexBytes, setHexBytes] = useState<Uint8Array | null>(activeDataset?.rawBytes || null);
  const [hexFileName, setHexFileName] = useState(activeDataset?.fileName || '');
  const [idOffset, setIdOffset] = useState('0');
  const [idHexInput, setIdHexInput] = useState('');

  const handleLoadBinaryForHex = async (file: File | undefined) => {
    if (!file) return;
    const buf = new Uint8Array(await file.arrayBuffer());
    setHexBytes(buf);
    setHexFileName(file.name);
    notify(`تم فحص ترويسة الملف: ${file.name} (${buf.length.toLocaleString()} بايت).`, 'success');
  };

  const hexSummary = useMemo(() => {
    if (!hexBytes) return null;
    const head = Array.from(hexBytes.subarray(0, 64))
      .map((b) => b.toString(16).toUpperCase().padStart(2, '0'))
      .join(' ');
    const ascii = Array.from(hexBytes.subarray(0, 64))
      .map((b) => (b >= 32 && b <= 126 ? String.fromCharCode(b) : '.'))
      .join('');
    const crc = computeCrc32(hexBytes);
    const sig =
      head.startsWith('52 61 72 21')
        ? 'RAR Archive'
        : head.startsWith('50 4B 03 04')
        ? 'ZIP / Samsung .scm'
        : head.startsWith('3C 3F 78 6D')
        ? 'XML Text File'
        : ascii.includes('Sunplus') || ascii.includes('SPHE')
        ? 'Sunplus Firmware/DB'
        : 'Binary Receiver File';
    return { head, ascii, crc, size: hexBytes.length, sig };
  }, [hexBytes]);

  const applyIdPatchAndDownload = () => {
    if (!hexBytes) return;
    const offset = Number(idOffset);
    const cleanHex = idHexInput.replace(/\s+/g, '');
    if (!Number.isInteger(offset) || offset < 0 || offset >= hexBytes.length) {
      notify('أدخل موضع بايت صحيح داخل حجم الملف.', 'error');
      return;
    }
    if (!/^[0-9a-fA-F]{2,}$/.test(cleanHex) || cleanHex.length % 2 !== 0) {
      notify('أدخل بايتات Hex صحيحة (مثال: 15 06 00 01).', 'error');
      return;
    }
    const patched = new Uint8Array(hexBytes);
    for (let i = 0; i < cleanHex.length; i += 2) {
      const idx = offset + i / 2;
      if (idx < patched.length) patched[idx] = parseInt(cleanHex.slice(i, i + 2), 16);
    }
    triggerDownload(
      new Blob([patched], { type: 'application/octet-stream' }),
      `${(hexFileName || 'file').replace(/\.[^.]+$/, '')}_id_patched.bin`
    );
    notify('تم تعديل بايتات الـ ID وتنزيل نسخة جديدة دون المساس بالملف الأصلي.', 'success');
  };

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap gap-1.5">
        {[
          { id: 'assistant' as const, label: 'مساعد AI', icon: MessageSquare },
          { id: 'dish' as const, label: 'بوصلة الطبق', icon: Compass },
          { id: 'firmware_mod' as const, label: 'تعديل السوفت', icon: Wrench },
          { id: 'diagnose' as const, label: 'فحص الملف', icon: Stethoscope },
          { id: 'bootlogo' as const, label: 'صورة إقلاع', icon: ImageIcon },
          { id: 'hex_id' as const, label: 'ID / Hex', icon: Binary },
        ].map((t) => {
          const Icon = t.icon;
          const active = tool === t.id;
          return (
            <button
              key={t.id}
              type="button"
              onClick={() => setTool(t.id)}
              className={`inline-flex items-center gap-2 px-3.5 py-2.5 min-h-[44px] rounded-xl border text-xs sm:text-sm font-semibold cursor-pointer whitespace-nowrap ${
                active
                  ? 'border-[var(--sat-primary)] bg-[var(--sat-primary-soft)] text-[var(--sat-primary)]'
                  : 'border-[var(--sat-line)] bg-[var(--sat-surface)] text-[var(--sat-ink-muted)]'
              }`}
            >
              <Icon className="w-4 h-4 shrink-0" />
              {t.label}
            </button>
          );
        })}
      </div>

      {/* 1. Diagnostics */}
      {tool === 'diagnose' && (
        <div className="space-y-4">
          <div className="rounded-2xl border border-[var(--sat-line)] bg-[var(--sat-surface)] p-4 flex flex-wrap items-center justify-between gap-3">
            <div className="space-y-1">
              <div className="text-sm font-bold text-[var(--sat-ink)]">
                فحص سريع: {localDiag.detectedFormat}
              </div>
              <div className="text-xs text-[var(--sat-ink-muted)] tabular-nums">
                {localDiag.channelCount} قناة ({localDiag.tvCount} تلفزيون · {localDiag.radioCount} راديو) · {localDiag.satelliteCount} قمر · {localDiag.uniqueTpCount} تردد فريد · {localDiag.missingTpCount} بدون تردد · {localDiag.duplicateNameCount} مكررة
              </div>
            </div>
            <button
              type="button"
              onClick={runAiDiagnosis}
              disabled={diagLoading || activeChannels.length === 0}
              className="inline-flex items-center gap-2 px-5 py-2.5 min-h-[44px] rounded-xl bg-[var(--sat-primary)] text-white text-sm font-bold disabled:opacity-40 cursor-pointer whitespace-nowrap"
            >
              {diagLoading ? <Loader2 className="w-4 h-4 animate-spin" /> : <Sparkles className="w-4 h-4" />}
              تحليل عميق واقتراح إصلاحات
            </button>
          </div>

          {localDiag.issues.length > 0 && (
            <div className="rounded-2xl border border-[var(--sat-accent)]/40 bg-[var(--sat-accent-soft)]/40 p-4 space-y-1.5">
              <h3 className="text-sm font-bold text-[var(--sat-accent)]">ملاحظات الفحص المحلي</h3>
              {localDiag.issues.map((iss, i) => (
                <div key={i} className="text-xs text-[var(--sat-ink)]">• {iss}</div>
              ))}
            </div>
          )}

          {aiDiag && (
            <div className="rounded-2xl border border-[var(--sat-line)] bg-[var(--sat-surface)] p-5 space-y-4">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div>
                  <div className="text-base font-bold text-[var(--sat-ink)]">الجهاز / الصيغة المرجّحة: {aiDiag.identifiedDevice}</div>
                  <p className="text-xs text-[var(--sat-ink-muted)] mt-1">{aiDiag.formatAssessment}</p>
                </div>
                <div className="text-center px-4 py-2 rounded-xl bg-[var(--sat-primary-soft)]">
                  <div className="text-[11px] text-[var(--sat-ink-muted)]">سلامة الملف</div>
                  <div className="text-xl font-extrabold text-[var(--sat-primary)] tabular-nums">{aiDiag.healthScore}/100</div>
                </div>
              </div>

              {aiDiag.issues?.length > 0 && (
                <div className="space-y-2">
                  <h4 className="text-sm font-bold text-[var(--sat-ink)]">المشاكل المكتشفة وحلولها</h4>
                  {aiDiag.issues.map((it, idx) => (
                    <div key={idx} className="rounded-xl border border-[var(--sat-line)] bg-[var(--sat-surface-2)] p-3">
                      <div className="text-xs font-bold text-[var(--sat-ink)]">{it.title}</div>
                      <div className="text-xs text-[var(--sat-ink-muted)] mt-0.5">{it.suggestion}</div>
                    </div>
                  ))}
                </div>
              )}

              {aiDiag.preSaveTips?.length > 0 && (
                <div className="space-y-1.5 border-t border-[var(--sat-line)] pt-3">
                  <h4 className="text-sm font-bold text-[var(--sat-ink)]">اقتراحات التحسين قبل الحفظ</h4>
                  {aiDiag.preSaveTips.map((tip, idx) => (
                    <div key={idx} className="text-xs text-[var(--sat-ink-muted)]">• {tip}</div>
                  ))}
                </div>
              )}
            </div>
          )}
        </div>
      )}

      {/* 2. ChatGPT / Copilot / Meta AI-style Streaming Assistant */}
      {tool === 'assistant' && (
        <AiAssistantChat
          activeDataset={activeDataset}
          activeSatellites={activeSatellites}
          activeChannels={activeChannels}
          notify={notify}
        />
      )}

      {/* 2b. Universal Firmware Modification Studio */}
      {tool === 'firmware_mod' && (
        <div className="space-y-4">
          <div className="rounded-2xl border border-[var(--sat-line)] bg-[var(--sat-surface)] p-4 sm:p-5 space-y-4">
            <div className="flex flex-wrap items-start justify-between gap-3">
              <h3 className="text-base font-extrabold text-[var(--sat-ink)] flex items-center gap-2">
                <Wrench className="w-4 h-4 text-[var(--sat-primary)]" />
                تعديل السوفت
              </h3>
              <div className="flex flex-wrap gap-2">
                <label className="inline-flex items-center gap-1.5 px-3.5 py-2 min-h-[40px] rounded-xl bg-[var(--sat-primary)] text-white text-xs font-bold cursor-pointer">
                  <Upload className="w-4 h-4" />
                  رفع السوفت الأساسي
                  <input type="file" className="hidden" onChange={(e) => handleLoadFirmware(e.target.files?.[0], false)} />
                </label>
                <label className="inline-flex items-center gap-1.5 px-3.5 py-2 min-h-[40px] rounded-xl border border-[var(--sat-line)] bg-[var(--sat-surface-2)] text-xs font-bold cursor-pointer">
                  <Upload className="w-4 h-4" />
                  سوفت ثاني (للنقل)
                  <input type="file" className="hidden" onChange={(e) => handleLoadFirmware(e.target.files?.[0], true)} />
                </label>
              </div>
            </div>

            {fwAnalysis && (
              <div className="rounded-xl bg-[var(--sat-surface-2)] p-3 text-xs text-[var(--sat-ink)] flex flex-wrap gap-x-4 gap-y-1 tabular-nums">
                <span>الملف: <strong>{fwName}</strong></span>
                <span>الحجم: <strong>{fwAnalysis.size.toLocaleString()} بايت</strong></span>
                <span>المعالج المرجّح: <strong>{fwAnalysis.chipsetGuess}</strong></span>
                <span>CRC32: <span dir="ltr" className="font-mono-data font-bold text-[var(--sat-primary)]">{fwAnalysis.crc}</span></span>
                <span>صور لوجو JPEG مكتشفة: <strong>{fwAnalysis.jpegSlots.length}</strong></span>
              </div>
            )}
          </div>

          {/* Safe In-Place Boot Logo Replacement */}
          <div className="rounded-2xl border border-[var(--sat-line)] bg-[var(--sat-surface)] p-4 sm:p-5 space-y-3">
            <h4 className="text-sm font-extrabold text-[var(--sat-ink)] flex items-center gap-2">
              <ImageIcon className="w-4 h-4 text-[var(--sat-primary)]" />
              تغيير لوجو الإقلاع داخل السوفت مباشرة
            </h4>
            {!fwAnalysis ? null : fwAnalysis.jpegSlots.length === 0 ? (
              <p className="text-xs text-[var(--sat-accent)]">
                لا توجد شريحة JPEG ظاهرة في هذا الملف.
              </p>
            ) : (
              <div className="space-y-3">
                <div className="flex flex-wrap items-center gap-2">
                  <select
                    value={selectedLogoSlotIdx}
                    onChange={(e) => setSelectedLogoSlotIdx(Number(e.target.value))}
                    className="px-3 py-2 min-h-[40px] rounded-xl border border-[var(--sat-line)] bg-[var(--sat-surface-2)] text-xs font-semibold"
                  >
                    {fwAnalysis.jpegSlots.map((slot) => (
                      <option key={slot.index} value={slot.index}>
                        لوجو #{slot.index + 1} · موضع {slot.offset.toLocaleString()} · السعة {Math.round(slot.size / 1024)} ك.ب
                      </option>
                    ))}
                  </select>
                  <label className="inline-flex items-center gap-1.5 px-3.5 py-2 min-h-[40px] rounded-xl border border-[var(--sat-primary)]/40 bg-[var(--sat-primary-soft)]/50 text-[var(--sat-primary)] text-xs font-bold cursor-pointer">
                    <Upload className="w-3.5 h-3.5" />
                    {replacementLogoFile ? replacementLogoFile.name : 'اختيار صورة اللوجو الجديدة'}
                    <input type="file" accept="image/*" className="hidden" onChange={(e) => handlePickReplacementLogo(e.target.files?.[0])} />
                  </label>
                  <button
                    type="button"
                    onClick={handlePatchFirmwareLogo}
                    disabled={!replacementLogoPreview}
                    className="inline-flex items-center gap-1.5 px-4 py-2 min-h-[40px] rounded-xl bg-[var(--sat-primary)] text-white text-xs font-bold disabled:opacity-40 cursor-pointer"
                  >
                    <Download className="w-3.5 h-3.5" />
                    استبدال وتنزيل السوفت المعدّل
                  </button>
                </div>
                {replacementLogoPreview && (
                  <img src={replacementLogoPreview} alt="معاينة اللوجو" className="max-h-40 rounded-xl border border-[var(--sat-line)] object-cover" />
                )}
              </div>
            )}
          </div>

          {/* Menu Skin Palette Builder */}
          <div className="rounded-2xl border border-[var(--sat-line)] bg-[var(--sat-surface)] p-4 sm:p-5 space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h4 className="text-sm font-extrabold text-[var(--sat-ink)] flex items-center gap-2">
                <Palette className="w-4 h-4 text-[var(--sat-primary)]" />
                تصميم شكل وألوان قائمة الريسيفر (Menu Skin)
              </h4>
              <button
                type="button"
                onClick={handleExportSkinTheme}
                className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl border border-[var(--sat-line)] bg-[var(--sat-surface-2)] text-xs font-bold cursor-pointer"
              >
                <Download className="w-3.5 h-3.5" />
                تصدير ملف ألوان القائمة
              </button>
            </div>
            <div className="grid grid-cols-1 md:grid-cols-2 gap-4 items-center">
              <div className="grid grid-cols-2 gap-2.5 text-xs">
                {[
                  { label: 'اللون الأساسي', val: skinPrimary, set: setSkinPrimary },
                  { label: 'خلفية القائمة', val: skinBg, set: setSkinBg },
                  { label: 'لون النص', val: skinText, set: setSkinText },
                  { label: 'لون التحديد / الإشارة', val: skinAccent, set: setSkinAccent },
                ].map((c) => (
                  <label key={c.label} className="flex items-center justify-between gap-2 p-2.5 rounded-xl bg-[var(--sat-surface-2)]">
                    <span className="font-semibold">{c.label}</span>
                    <input type="color" value={c.val} onChange={(e) => c.set(e.target.value)} className="w-8 h-7 rounded border-0 cursor-pointer" />
                  </label>
                ))}
              </div>
              <div
                className="rounded-xl p-3 border border-white/10 space-y-2 shadow-inner"
                style={{ backgroundColor: skinBg, color: skinText }}
              >
                <div className="flex items-center justify-between text-xs font-bold pb-1.5 border-b border-white/15">
                  <span>قائمة الريسيفر (معاينة)</span>
                  <span style={{ color: skinAccent }}>92% إشارة</span>
                </div>
                <div className="space-y-1 text-xs">
                  <div className="px-2.5 py-1.5 rounded-lg font-bold" style={{ backgroundColor: skinPrimary, color: '#fff' }}>
                    1. المجد للقرآن الكريم
                  </div>
                  <div className="px-2.5 py-1 rounded-lg opacity-85">2. السعودية قرآن HD</div>
                  <div className="px-2.5 py-1 rounded-lg opacity-85">3. الجزيرة الإخبارية</div>
                </div>
              </div>
            </div>
          </div>

          {/* Transfer Bytes/Region Between Two Firmwares */}
          <div className="rounded-2xl border border-[var(--sat-line)] bg-[var(--sat-surface)] p-4 sm:p-5 space-y-3">
            <h4 className="text-sm font-extrabold text-[var(--sat-ink)] flex items-center gap-2">
              <Binary className="w-4 h-4 text-[var(--sat-primary)]" />
              نقل قطاع بين سوفتين
            </h4>
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
              <input type="number" min={0} value={xferStart} onChange={(e) => setXferStart(e.target.value)} placeholder="بداية البايت (Offset)" className="px-3 py-2 rounded-xl border border-[var(--sat-line)] bg-[var(--sat-surface-2)] font-mono-data text-xs" />
              <input type="number" min={1} value={xferLength} onChange={(e) => setXferLength(e.target.value)} placeholder="الحجم بالبايت (Length)" className="px-3 py-2 rounded-xl border border-[var(--sat-line)] bg-[var(--sat-surface-2)] font-mono-data text-xs" />
              <button
                type="button"
                onClick={handleTransferFirmwareRegion}
                disabled={!fwBytes || !fwSecondBytes}
                className="px-4 py-2 rounded-xl bg-[var(--sat-accent)] text-white text-xs font-bold disabled:opacity-40 cursor-pointer"
              >
                نقل وتنزيل السوفت الناتج
              </button>
            </div>
          </div>

          {/* Universal AI Firmware Guide */}
          <div className="rounded-2xl border border-[var(--sat-line)] bg-[var(--sat-surface)] p-4 sm:p-5 space-y-3">
            <h4 className="text-sm font-extrabold text-[var(--sat-ink)] flex items-center gap-2">
              <Sparkles className="w-4 h-4 text-[var(--sat-primary)]" />
              دليل الذكاء الاصطناعي لتعديل أي سوفت
            </h4>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
              <input
                type="text"
                value={fwDeviceInput}
                onChange={(e) => setFwDeviceInput(e.target.value)}
                placeholder="نوع الجهاز / المعالج (مثال: Sunplus 1506TV / GX6605S / Starsat / ALi / Enigma2)"
                className="px-3.5 py-2.5 min-h-[42px] rounded-xl border border-[var(--sat-line)] bg-[var(--sat-surface-2)] text-sm"
              />
              <input
                type="text"
                value={fwTaskInput}
                onChange={(e) => setFwTaskInput(e.target.value)}
                placeholder="ماذا تريد تعديله؟ (لوجو، قائمة، نقل ملفات، دمج، فك سوفت...)"
                className="px-3.5 py-2.5 min-h-[42px] rounded-xl border border-[var(--sat-line)] bg-[var(--sat-surface-2)] text-sm"
              />
            </div>
            <button
              type="button"
              onClick={handleGenerateFwGuide}
              disabled={fwGuideLoading}
              className="inline-flex items-center gap-2 px-5 py-2.5 min-h-[42px] rounded-xl bg-[var(--sat-primary)] text-white text-xs font-bold disabled:opacity-50 cursor-pointer"
            >
              {fwGuideLoading ? <Loader2 className="w-4 h-4 animate-spin" /> : <Sparkles className="w-4 h-4" />}
              توليد خطوات تعديل السوفت فوراً
            </button>
            {fwGuideText && (
              <div className="rounded-xl border border-[var(--sat-line)] bg-[var(--sat-surface-2)] p-4 text-sm leading-relaxed whitespace-pre-wrap text-[var(--sat-ink)]">
                {fwGuideText}
              </div>
            )}
          </div>
        </div>
      )}

      {/* 3. Right-Angle Multi-Satellite Compass & Dish Alignment */}
      {tool === 'dish' && (
        <div className="rounded-2xl border border-[var(--sat-line)] bg-[var(--sat-surface)] p-4 sm:p-5 space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h3 className="text-base font-extrabold text-[var(--sat-ink)] flex items-center gap-2">
              <Compass className="w-5 h-5 text-[var(--sat-primary)]" />
              بوصلة توجيه الطبق
            </h3>
            <div className="flex flex-wrap items-center gap-2">
              {compassNeedsIosTap && (
                <button
                  type="button"
                  onClick={() => void startLiveCompass(true)}
                  className="px-3.5 py-2 rounded-xl text-xs font-bold cursor-pointer inline-flex items-center gap-1.5 bg-[var(--sat-primary)] text-white"
                >
                  <Compass className="w-3.5 h-3.5" />
                  <span>السماح بالبوصلة</span>
                </button>
              )}
              <button
                type="button"
                onClick={() => {
                  if (!navigator.geolocation) return;
                  navigator.geolocation.getCurrentPosition(
                    (pos) => {
                      setLat(pos.coords.latitude.toFixed(4));
                      setLon(pos.coords.longitude.toFixed(4));
                      notify('تم تحديث الموقع.', 'success');
                    },
                    () => notify('أدخل الإحداثيات يدوياً.', 'info')
                  );
                }}
                className="px-3.5 py-2 rounded-xl border border-[var(--sat-line)] bg-[var(--sat-surface-2)] text-xs font-bold cursor-pointer"
              >
                موقعي الحالي
              </button>
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
            <input value={lat} onChange={(e) => setLat(e.target.value)} dir="ltr" placeholder="Latitude" className="w-full px-3 py-2 rounded-xl border border-[var(--sat-line)] bg-[var(--sat-surface-2)] font-mono-data text-sm" />
            <input value={lon} onChange={(e) => setLon(e.target.value)} dir="ltr" placeholder="Longitude" className="w-full px-3 py-2 rounded-xl border border-[var(--sat-line)] bg-[var(--sat-surface-2)] font-mono-data text-sm" />
            <select value={satLon} onChange={(e) => setSatLon(Number(e.target.value))} className="w-full px-3 py-2 rounded-xl border border-[var(--sat-line)] bg-[var(--sat-surface-2)] text-sm font-semibold">
              {SAT_LONGITUDES.map((s) => (
                <option key={s.label} value={s.lon}>{s.label}</option>
              ))}
            </select>
          </div>

          {dishAngles && (() => {
            const rawDiff =
              deviceHeading !== null
                ? ((((dishAngles.azimuthNum - deviceHeading) % 360) + 540) % 360) - 180
                : null;
            const isAligned = rawDiff !== null && Math.abs(rawDiff) <= 5;
            const dialRotate = liveCompassActive && deviceHeading !== null ? -smoothDialRef.current : 0;
            return (
            <div className="grid grid-cols-1 lg:grid-cols-12 gap-4 items-center">
              {/* Main Right-Angle SVG Compass plotting ALL satellites */}
              <div className="lg:col-span-7 flex flex-col items-center gap-2">
                {liveCompassActive && (
                  <div className="w-full max-w-[360px] flex flex-col items-center gap-2">
                    <div className="flex flex-wrap items-center justify-center gap-2">
                      <div className={`px-3.5 py-1.5 rounded-xl text-xs font-extrabold tabular-nums border ${
                        isAligned
                          ? 'bg-emerald-500/15 text-emerald-700 dark:text-emerald-400 border-emerald-500/40'
                          : compassBlocked
                          ? 'bg-amber-500/10 text-amber-800 dark:text-amber-300 border-amber-500/35'
                          : 'bg-[var(--sat-primary-soft)] text-[var(--sat-primary)] border-[var(--sat-primary)]/25'
                      }`}>
                        {deviceHeading === null
                          ? compassBlocked
                            ? 'بانتظار مستشعر الهاتف...'
                            : 'حرّك هاتفك الآن لربط البوصلة...'
                          : isAligned
                          ? `متجه الآن نحو القمر ✓ (${deviceHeading.toFixed(0)}°)`
                          : `اتجاه الهاتف: ${deviceHeading.toFixed(0)}° · لف ${rawDiff! > 0 ? 'يميناً' : 'يساراً'} ${Math.abs(rawDiff!).toFixed(0)}°`}
                      </div>
                      {compassSourceLabel && (
                        <span className="px-2.5 py-1 rounded-lg text-[10px] font-bold border bg-emerald-500/10 text-emerald-700 dark:text-emerald-400 border-emerald-500/30">
                          {compassSourceLabel}
                        </span>
                      )}
                    </div>
                    {compassBlocked && compassErrorMsg && (
                      <div className="w-full rounded-xl border border-amber-500/35 bg-amber-500/10 p-2.5 text-center space-y-2">
                        <p className="text-[11px] font-semibold text-amber-900 dark:text-amber-200 leading-relaxed">
                          {compassErrorMsg}
                        </p>
                        {isInIframe && typeof window !== 'undefined' && (
                          <a
                            href={window.location.href}
                            target="_blank"
                            rel="noopener noreferrer"
                            className="inline-flex items-center justify-center px-3.5 py-1.5 rounded-lg text-[11px] font-extrabold bg-[var(--sat-primary)] text-white"
                          >
                            فتح خارج الإطار لتشغيل بوصلة الهاتف
                          </a>
                        )}
                      </div>
                    )}
                  </div>
                )}
                <svg
                  ref={compassSvgRef}
                  viewBox="0 0 360 360"
                  className="w-full max-w-[360px] select-none pointer-events-auto"
                >
                  {/* Fixed phone forward marker at top when live compass is active */}
                  {liveCompassActive && (
                    <polygon points="180,2 172,14 188,14" fill={isAligned ? '#10B981' : 'var(--sat-danger)'} />
                  )}
                  <g transform={`rotate(${dialRotate.toFixed(1)} 180 180)`}>
                  {/* Outer compass housing */}
                  <circle cx="180" cy="180" r="160" fill="var(--sat-surface-2)" stroke={isAligned ? '#10B981' : 'var(--sat-border)'} strokeWidth={isAligned ? '3' : '2'} />
                  <circle cx="180" cy="180" r="132" fill="none" stroke="var(--sat-border)" strokeWidth="1" strokeDasharray="4 4" />
                  <circle cx="180" cy="180" r="72" fill="none" stroke="var(--sat-border)" strokeWidth="1" />

                  {/* Orthogonal right-angle crosshairs (0°-180° N/S & 90°-270° E/W) */}
                  <line x1="180" y1="26" x2="180" y2="334" stroke="var(--sat-primary)" strokeOpacity="0.45" strokeWidth="1.5" />
                  <line x1="26" y1="180" x2="334" y2="180" stroke="var(--sat-primary)" strokeOpacity="0.45" strokeWidth="1.5" />
                  {/* Explicit 90° right-angle corner squares */}
                  <rect x="180" y="162" width="18" height="18" fill="none" stroke="var(--sat-accent)" strokeWidth="1.5" />
                  <rect x="162" y="180" width="18" height="18" fill="none" stroke="var(--sat-accent)" strokeWidth="1.5" />
                  <text x="202" y="175" fontSize="9" fontWeight="700" fill="var(--sat-accent)">90°</text>

                  {/* Degree ticks */}
                  {Array.from({ length: 36 }).map((_, idx) => {
                    const deg = idx * 10;
                    const rad = ((deg - 90) * Math.PI) / 180;
                    const isMajor = deg % 90 === 0;
                    const isMid = deg % 30 === 0;
                    const r1 = isMajor ? 140 : isMid ? 146 : 152;
                    const r2 = 158;
                    return (
                      <line
                        key={deg}
                        x1={180 + r1 * Math.cos(rad)}
                        y1={180 + r1 * Math.sin(rad)}
                        x2={180 + r2 * Math.cos(rad)}
                        y2={180 + r2 * Math.sin(rad)}
                        stroke={isMajor ? 'var(--sat-primary)' : 'var(--sat-text-muted)'}
                        strokeWidth={isMajor ? 2.5 : isMid ? 1.5 : 0.8}
                      />
                    );
                  })}

                  {/* Cardinal labels */}
                  <text x="180" y="16" textAnchor="middle" fontSize="13" fontWeight="800" fill="var(--sat-danger)">ش N 0°</text>
                  <text x="348" y="185" textAnchor="middle" fontSize="12" fontWeight="800" fill="var(--sat-text)">ق 90°</text>
                  <text x="180" y="352" textAnchor="middle" fontSize="13" fontWeight="800" fill="var(--sat-primary)">ج S 180°</text>
                  <text x="14" y="185" textAnchor="middle" fontSize="12" fontWeight="800" fill="var(--sat-text)">غ 270°</text>

                  {/* All satellites plotted around the compass ring */}
                  {compassSats.map((s) => {
                    const rad = ((s.azimuthNum - 90) * Math.PI) / 180;
                    const active = Math.abs(s.lon - satLon) < 0.05;
                    const rDot = 132;
                    const x = 180 + rDot * Math.cos(rad);
                    const y = 180 + rDot * Math.sin(rad);
                    return (
                      <g
                        key={s.label}
                        className="cursor-pointer"
                        onClick={() => setSatLon(s.lon)}
                      >
                        <circle
                          cx={x}
                          cy={y}
                          r={active ? 8 : 4.5}
                          fill={active ? 'var(--sat-accent)' : 'var(--sat-primary)'}
                          stroke="#fff"
                          strokeWidth={active ? 2 : 1}
                        />
                        {active && (
                          <text
                            x={180 + 108 * Math.cos(rad)}
                            y={180 + 108 * Math.sin(rad) + 4}
                            textAnchor="middle"
                            fontSize="10"
                            fontWeight="800"
                            fill="var(--sat-text)"
                          >
                            {s.short}
                          </text>
                        )}
                      </g>
                    );
                  })}

                  {/* Active Satellite Direction Needle */}
                  {(() => {
                    const rad = ((dishAngles.azimuthNum - 90) * Math.PI) / 180;
                    const tipX = 180 + 124 * Math.cos(rad);
                    const tipY = 180 + 124 * Math.sin(rad);
                    const tailX = 180 - 30 * Math.cos(rad);
                    const tailY = 180 - 30 * Math.sin(rad);
                    return (
                      <g>
                        <line x1={tailX} y1={tailY} x2={tipX} y2={tipY} stroke="var(--sat-danger)" strokeWidth="4" strokeLinecap="round" />
                        <circle cx="180" cy="180" r="8" fill="var(--sat-primary)" stroke="#fff" strokeWidth="2.5" />
                      </g>
                    );
                  })()}
                  </g>
                </svg>

                {/* Quick satellite direction buttons */}
                <div className="flex flex-wrap justify-center gap-1.5 mt-2">
                  {compassSats.map((s) => {
                    const active = Math.abs(s.lon - satLon) < 0.05;
                    return (
                      <button
                        key={s.label}
                        type="button"
                        onClick={() => setSatLon(s.lon)}
                        className={`px-2.5 py-1 rounded-lg text-[11px] font-bold border cursor-pointer tabular-nums ${
                          active
                            ? 'bg-[var(--sat-primary)] text-white border-[var(--sat-primary)]'
                            : 'bg-[var(--sat-surface-2)] text-[var(--sat-text)] border-[var(--sat-border)]'
                        }`}
                      >
                        {s.short} {s.azimuth}°
                      </button>
                    );
                  })}
                </div>
              </div>

              {/* Numeric readouts + Elevation Arc + LNB Skew Dial */}
              <div className="lg:col-span-5 space-y-3">
                <div className="grid grid-cols-3 gap-2">
                  <div className="rounded-xl bg-[var(--sat-surface-2)] p-3 text-center">
                    <div className="text-[11px] text-[var(--sat-ink-muted)] font-semibold">الاتجاه</div>
                    <div className="text-xl font-extrabold text-[var(--sat-primary)] tabular-nums mt-0.5">{dishAngles.azimuth}°</div>
                  </div>
                  <div className="rounded-xl bg-[var(--sat-surface-2)] p-3 text-center">
                    <div className="text-[11px] text-[var(--sat-ink-muted)] font-semibold">الارتفاع</div>
                    <div className="text-xl font-extrabold text-[var(--sat-primary)] tabular-nums mt-0.5">{dishAngles.elevation}°</div>
                  </div>
                  <div className="rounded-xl bg-[var(--sat-surface-2)] p-3 text-center">
                    <div className="text-[11px] text-[var(--sat-ink-muted)] font-semibold">العدسة</div>
                    <div className="text-xl font-extrabold text-[var(--sat-accent)] tabular-nums mt-0.5">{dishAngles.skew}°</div>
                  </div>
                </div>

                {/* Right-Angle Elevation Arc SVG */}
                <div className="rounded-xl bg-[var(--sat-surface-2)] p-3 flex items-center justify-around gap-3">
                  <svg viewBox="0 0 140 100" className="w-32">
                    <line x1="20" y1="82" x2="128" y2="82" stroke="var(--sat-border)" strokeWidth="2" />
                    <line x1="20" y1="82" x2="20" y2="12" stroke="var(--sat-border)" strokeWidth="2" />
                    <rect x="20" y="70" width="12" height="12" fill="none" stroke="var(--sat-accent)" strokeWidth="1.2" />
                    <path d="M 90 82 A 70 70 0 0 0 20 12" fill="none" stroke="var(--sat-border)" strokeWidth="1.5" strokeDasharray="3 3" />
                    {(() => {
                      const elRad = (Math.max(0, Math.min(90, dishAngles.elevationNum)) * Math.PI) / 180;
                      const tx = 20 + 72 * Math.cos(elRad);
                      const ty = 82 - 72 * Math.sin(elRad);
                      return <line x1="20" y1="82" x2={tx} y2={ty} stroke="var(--sat-primary)" strokeWidth="3.5" strokeLinecap="round" />;
                    })()}
                    <text x="68" y="20" fontSize="11" fontWeight="800" fill="var(--sat-primary)">{dishAngles.elevation}°</text>
                  </svg>

                  {/* LNB Skew Dial SVG */}
                  <svg viewBox="0 0 100 100" className="w-24">
                    <circle cx="50" cy="50" r="38" fill="none" stroke="var(--sat-border)" strokeWidth="2" />
                    <line x1="50" y1="12" x2="50" y2="88" stroke="var(--sat-border)" strokeWidth="1" strokeDasharray="3 3" />
                    <line x1="12" y1="50" x2="88" y2="50" stroke="var(--sat-border)" strokeWidth="1" strokeDasharray="3 3" />
                    <g transform={`rotate(${dishAngles.skewNum} 50 50)`}>
                      <line x1="50" y1="50" x2="50" y2="82" stroke="var(--sat-accent)" strokeWidth="5" strokeLinecap="round" />
                      <circle cx="50" cy="50" r="10" fill="var(--sat-primary)" />
                    </g>
                    <text x="50" y="98" textAnchor="middle" fontSize="10" fontWeight="800" fill="var(--sat-accent)">LNB {dishAngles.skew}°</text>
                  </svg>
                </div>

                {/* All satellites compact table */}
                <div className="rounded-xl border border-[var(--sat-line)] overflow-hidden max-h-44 overflow-y-auto divide-y divide-[var(--sat-line)] text-xs">
                  {compassSats.map((s) => (
                    <button
                      key={s.label}
                      type="button"
                      onClick={() => setSatLon(s.lon)}
                      className={`w-full px-3 py-1.5 flex items-center justify-between text-right cursor-pointer ${
                        Math.abs(s.lon - satLon) < 0.05 ? 'bg-[var(--sat-primary-soft)] font-bold' : 'hover:bg-[var(--sat-surface-2)]'
                      }`}
                    >
                      <span className="truncate">{s.label}</span>
                      <span className="font-mono-data tabular-nums text-[var(--sat-primary)] shrink-0">
                        {s.azimuth}° · ↑{s.elevation}°
                      </span>
                    </button>
                  ))}
                </div>
              </div>
            </div>
            );
          })()}
        </div>
      )}

      {/* 4. Boot Logo Converter */}
      {tool === 'bootlogo' && (
        <div className="rounded-2xl border border-[var(--sat-line)] bg-[var(--sat-surface)] p-5 space-y-4">
          <h3 className="text-base font-bold text-[var(--sat-ink)]">صانع ومحوّل خلفية الإقلاع لأجهزة Sunplus و GX</h3>
          <div className="flex flex-wrap items-center gap-3">
            <label className="inline-flex items-center gap-2 px-4 py-2.5 min-h-[44px] rounded-xl bg-[var(--sat-primary)] text-white text-sm font-bold cursor-pointer">
              <Upload className="w-4 h-4" />
              اختيار صورة
              <input type="file" accept="image/*" className="hidden" onChange={(e) => handlePickLogo(e.target.files?.[0])} />
            </label>
            <select value={logoSize} onChange={(e) => setLogoSize(e.target.value as typeof logoSize)} className="px-3 py-2.5 min-h-[44px] rounded-xl border border-[var(--sat-line)] bg-[var(--sat-surface-2)] text-sm">
              <option value="1280x720">HD — 1280×720</option>
              <option value="720x576">SD — 720×576</option>
            </select>
            <label className="flex items-center gap-2 text-xs text-[var(--sat-ink-muted)]">
              الجودة:
              <input type="range" min={0.4} max={0.98} step={0.05} value={logoQuality} onChange={(e) => setLogoQuality(Number(e.target.value))} />
              <span className="tabular-nums">{Math.round(logoQuality * 100)}%</span>
            </label>
          </div>
          {logoSrc && (
            <div className="space-y-3">
              <img src={logoSrc} alt="معاينة خلفية الإقلاع" className="max-h-64 rounded-xl border border-[var(--sat-line)] object-cover" />
              <div className="flex flex-wrap gap-2">
                <button type="button" onClick={() => exportLogo('jpeg')} className="inline-flex items-center gap-2 px-4 py-2.5 min-h-[44px] rounded-xl bg-[var(--sat-primary)] text-white text-sm font-bold cursor-pointer">
                  <Download className="w-4 h-4" />
                  تصدير JPG جاهز للريسيفر
                </button>
                <button type="button" onClick={() => exportLogo('png')} className="inline-flex items-center gap-2 px-4 py-2.5 min-h-[44px] rounded-xl border border-[var(--sat-line)] bg-[var(--sat-surface-2)] text-sm font-bold cursor-pointer">
                  <Download className="w-4 h-4" />
                  تصدير PNG
                </button>
              </div>
            </div>
          )}
          <canvas ref={canvasRef} className="hidden" />
        </div>
      )}

      {/* 5. Binary Header & ID Inspector */}
      {tool === 'hex_id' && (
        <div className="rounded-2xl border border-[var(--sat-line)] bg-[var(--sat-surface)] p-5 space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <h3 className="text-base font-bold text-[var(--sat-ink)]">فاحص ترويسة الملف وتغيير ID (ALi / GX / Sunplus)</h3>
            </div>
            <label className="inline-flex items-center gap-2 px-4 py-2.5 min-h-[44px] rounded-xl bg-[var(--sat-primary)] text-white text-sm font-bold cursor-pointer">
              <Upload className="w-4 h-4" />
              رفع ملف للفحص
              <input type="file" className="hidden" onChange={(e) => handleLoadBinaryForHex(e.target.files?.[0])} />
            </label>
          </div>

          {hexSummary ? (
            <div className="space-y-3">
              <div className="text-xs text-[var(--sat-ink)] tabular-nums">
                الملف: <strong>{hexFileName}</strong> · الحجم: <strong>{hexSummary.size.toLocaleString()} بايت</strong> · النوع المرجّح: <strong>{hexSummary.sig}</strong> · CRC32: <span dir="ltr" className="font-mono-data text-[var(--sat-primary)]">{hexSummary.crc}</span>
              </div>
              <div dir="ltr" className="rounded-xl bg-[var(--sat-surface-2)] p-3 font-mono-data text-[11px] leading-relaxed break-all text-[var(--sat-ink)]">
                {hexSummary.head}
              </div>
              <div dir="ltr" className="rounded-xl bg-[var(--sat-surface-2)] p-3 font-mono-data text-[11px] text-[var(--sat-ink-muted)] break-all">
                {hexSummary.ascii}
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-2 pt-2 border-t border-[var(--sat-line)]">
                <input type="number" min={0} value={idOffset} onChange={(e) => setIdOffset(e.target.value)} placeholder="موضع البايت (Offset)" className="px-3 py-2.5 rounded-xl border border-[var(--sat-line)] bg-[var(--sat-surface-2)] text-sm font-mono-data" />
                <input type="text" value={idHexInput} onChange={(e) => setIdHexInput(e.target.value)} placeholder="قيمة Hex الجديدة (مثال: 15 06)" dir="ltr" className="px-3 py-2.5 rounded-xl border border-[var(--sat-line)] bg-[var(--sat-surface-2)] text-sm font-mono-data" />
                <button type="button" onClick={applyIdPatchAndDownload} className="px-4 py-2.5 rounded-xl bg-[var(--sat-accent)] text-white text-sm font-bold cursor-pointer">
                  تعديل وتنزيل نسخة
                </button>
              </div>
            </div>
          ) : (
            <div className="rounded-xl border border-dashed border-[var(--sat-line)] p-6 text-center text-xs text-[var(--sat-ink-muted)]">
              ارفع ملف .bin أو .abs أو استخدم الملف المفتوح لعرض ترويسة Hex وحساب CRC32.
            </div>
          )}
        </div>
      )}
    </div>
  );
};
