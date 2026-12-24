import React, { useEffect, useRef, useState } from 'react';
import L from 'leaflet';
import { Crosshair, MapPin } from 'lucide-react';
import { SYRIAN_CITIES } from '../data/taibaDefaults';

interface UnloadingMapPickerProps {
  city: string;
  address: string;
  lat: number;
  lng: number;
  onCityChange: (city: string, lat: number, lng: number) => void;
  onAddressChange: (address: string) => void;
  onCoordinatesChange: (lat: number, lng: number) => void;
}

const tankerPinIcon = L.divIcon({
  className: 'taiba-map-pin',
  html: `<div style="width:28px;height:28px;border-radius:9999px;background:#154035;border:3px solid #ffffff;box-shadow:0 4px 12px rgba(21,64,53,0.45);display:flex;align-items:center;justify-content:center;">
    <div style="width:8px;height:8px;border-radius:9999px;background:#ffffff;"></div>
  </div>`,
  iconSize: [28, 28],
  iconAnchor: [14, 14],
});

export const UnloadingMapPicker: React.FC<UnloadingMapPickerProps> = ({
  city,
  address,
  lat,
  lng,
  onCityChange,
  onAddressChange,
  onCoordinatesChange,
}) => {
  const mapContainerRef = useRef<HTMLDivElement | null>(null);
  const mapRef = useRef<L.Map | null>(null);
  const markerRef = useRef<L.Marker | null>(null);
  const [geoMessage, setGeoMessage] = useState<string | null>(null);
  const [locating, setLocating] = useState(false);
  const [mapUnavailable, setMapUnavailable] = useState(false);

  useEffect(() => {
    if (!mapContainerRef.current || mapRef.current) return;

    const map = L.map(mapContainerRef.current, {
      center: [lat, lng],
      zoom: 12,
      zoomControl: true,
    });

    const tileLayer = L.tileLayer('https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png', {
      attribution: '&copy; OpenStreetMap',
      maxZoom: 18,
    }).addTo(map);
    tileLayer.on('tileerror', () => setMapUnavailable(true));
    tileLayer.on('load', () => setMapUnavailable(false));

    const marker = L.marker([lat, lng], {
      draggable: true,
      icon: tankerPinIcon,
    }).addTo(map);

    marker.on('dragend', () => {
      const pos = marker.getLatLng();
      onCoordinatesChange(Number(pos.lat.toFixed(6)), Number(pos.lng.toFixed(6)));
      setGeoMessage(null);
    });

    map.on('click', (e: L.LeafletMouseEvent) => {
      marker.setLatLng(e.latlng);
      onCoordinatesChange(Number(e.latlng.lat.toFixed(6)), Number(e.latlng.lng.toFixed(6)));
      setGeoMessage(null);
    });

    mapRef.current = map;
    markerRef.current = marker;

    const resizeTimer = window.setTimeout(() => {
      map.invalidateSize();
    }, 150);

    return () => {
      window.clearTimeout(resizeTimer);
      map.remove();
      mapRef.current = null;
      markerRef.current = null;
    };
  }, []);

  useEffect(() => {
    if (!mapRef.current || !markerRef.current) return;
    const currentPos = markerRef.current.getLatLng();
    const diff = Math.abs(currentPos.lat - lat) + Math.abs(currentPos.lng - lng);
    if (diff > 0.0001) {
      markerRef.current.setLatLng([lat, lng]);
      mapRef.current.flyTo([lat, lng], 12, { duration: 0.5 });
    }
  }, [lat, lng]);

  const handleUseCurrentGps = () => {
    if (!navigator.geolocation) {
      setGeoMessage('المتصفح لا يدعم تحديد الموقع التلقائي، يرجى النقر على الخريطة.');
      return;
    }
    setLocating(true);
    setGeoMessage(null);
    navigator.geolocation.getCurrentPosition(
      (pos) => {
        setLocating(false);
        const nextLat = Number(pos.coords.latitude.toFixed(6));
        const nextLng = Number(pos.coords.longitude.toFixed(6));
        onCoordinatesChange(nextLat, nextLng);
        setGeoMessage('تم التقاط إحداثيات موقعك الحالي بنجاح.');
      },
      () => {
        setLocating(false);
        setGeoMessage('تعذر الوصول إلى GPS. يمكنك النقر مباشرة على الخريطة لتثبيت الدبوس.');
      },
      { enableHighAccuracy: true, timeout: 8000 }
    );
  };

  return (
    <div className="space-y-4">
      <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
        <div>
          <label className="block text-xs font-semibold text-[#1A2421] mb-1.5">
            المدينة / المنطقة الصناعية
          </label>
          <select
            value={city}
            onChange={(e) => {
              const chosen = SYRIAN_CITIES.find((c) => c.name === e.target.value);
              if (chosen) {
                onCityChange(chosen.name, chosen.lat, chosen.lng);
              } else {
                onCityChange(e.target.value, lat, lng);
              }
            }}
            className="w-full px-3 py-2.5 text-sm rounded-lg border border-[#DDE5E1] bg-white focus:outline-none focus:border-[#154035]"
          >
            {SYRIAN_CITIES.map((c) => (
              <option key={c.name} value={c.name}>
                {c.name} ({c.regionLabel})
              </option>
            ))}
          </select>
        </div>

        <div>
          <label className="block text-xs font-semibold text-[#1A2421] mb-1.5">
            العنوان التفصيلي لموقع التفريغ
          </label>
          <input
            type="text"
            required
            maxLength={300}
            value={address}
            onChange={(e) => onAddressChange(e.target.value)}
            placeholder="مثال: المنطقة الصناعية · شارع رقم 4 · بوابة المستودع الشرقي"
            className="w-full px-3 py-2.5 text-sm rounded-lg border border-[#DDE5E1] bg-white focus:outline-none focus:border-[#154035]"
          />
        </div>
      </div>

      <div className="relative border border-[#DDE5E1] rounded-xl overflow-hidden bg-[#EEF2F0]">
        <div className="px-4 py-2.5 bg-white border-b border-[#DDE5E1] flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2 text-xs text-[#4B5B55]">
            <MapPin className="w-4 h-4 text-[#154035]" />
            <span>انقر على الخريطة أو اسحب الدبوس لتحديد نقطة التفريغ الدقيقة للصهريج</span>
          </div>
          <div className="flex items-center gap-3">
            <span className="font-mono-code text-xs text-[#154035] bg-[#F0F4F2] px-2.5 py-1 rounded-md tabular-nums" dir="ltr">
              {lat.toFixed(4)}, {lng.toFixed(4)}
            </span>
            <button
              type="button"
              onClick={handleUseCurrentGps}
              disabled={locating}
              className="px-3 py-1.5 text-xs font-semibold text-[#154035] border border-[#154035]/30 hover:bg-[#154035]/5 rounded-lg flex items-center gap-1.5 transition-colors whitespace-nowrap"
            >
              <Crosshair className="w-3.5 h-3.5" />
              <span>{locating ? 'جاري التحديد...' : 'موقعي الحالي (GPS)'}</span>
            </button>
          </div>
        </div>

        <div
          ref={mapContainerRef}
          className="w-full h-64 md:h-72 relative"
          aria-label="خريطة تحديد موقع التفريغ"
        />

        {mapUnavailable && (
          <div className="absolute inset-x-0 bottom-0 px-4 py-2.5 bg-[#FFF7E8]/95 border-t border-[#F2D9A7] text-xs text-[#7A4D00]">
            تعذر تحميل خرائط الشوارع. يمكن متابعة الطلب باستخدام الإحداثيات والعنوان التفصيلي.
          </div>
        )}

        {geoMessage && (
          <div className="px-4 py-2 bg-[#F6F8F7] border-t border-[#DDE5E1] text-xs text-[#154035]">
            {geoMessage}
          </div>
        )}
      </div>
    </div>
  );
};
