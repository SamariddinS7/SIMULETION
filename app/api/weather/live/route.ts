import { NextRequest, NextResponse } from 'next/server';

export async function GET(req: NextRequest) {
  try {
    const lat = Number(req.nextUrl.searchParams.get('lat') ?? '39.6542');
    const lng = Number(req.nextUrl.searchParams.get('lng') ?? '66.9597');

    const url = `https://api.open-meteo.com/v1/forecast?latitude=${lat}&longitude=${lng}&current=temperature_2m,relative_humidity_2m,precipitation,weather_code,wind_speed_10m,wind_direction_10m`;

    const externalRes = await fetch(url, {
      headers: { 'User-Agent': 'HydroTwin-SAR-DigitalTwin' },
    });

    if (!externalRes.ok) {
      return NextResponse.json({
        source: 'simulated_fallback',
        temperatureC: 22.4,
        humidityPct: 48,
        precipitationMmH: 1.2,
        windSpeedMps: 4.5,
        windDirectionDeg: 210,
        weatherCode: 3,
      });
    }

    const data = await externalRes.json();
    const cur = data.current ?? {};

    return NextResponse.json({
      source: 'open_meteo_live',
      temperatureC: cur.temperature_2m ?? 21.0,
      humidityPct: cur.relative_humidity_2m ?? 50,
      precipitationMmH: cur.precipitation ?? 0.0,
      windSpeedMps: Number(((cur.wind_speed_10m ?? 14) / 3.6).toFixed(1)), // km/h to m/s
      windDirectionDeg: cur.wind_direction_10m ?? 180,
      weatherCode: cur.weather_code ?? 0,
    });
  } catch (err) {
    return NextResponse.json({
      source: 'simulated_fallback',
      temperatureC: 21.5,
      humidityPct: 52,
      precipitationMmH: 0.5,
      windSpeedMps: 3.8,
      windDirectionDeg: 190,
      weatherCode: 1,
      error: String(err),
    });
  }
}
