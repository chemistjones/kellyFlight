import json, math, sys
LON0, LON1, LAT0, LAT1 = 90.0, 252.0, -6.0, 60.0
W = 1000.0
def my(lat): return math.log(math.tan(math.pi/4 + math.radians(lat)/2))
K = W / math.radians(LON1-LON0)
H = (my(LAT1)-my(LAT0))*K
def proj(lon, lat):
    lat = max(-80, min(84, lat))
    return ((math.radians(lon-LON0))*K, (my(LAT1)-my(lat))*K)
src = json.load(open(sys.argv[1]))
parts = []
for f in src['features']:
    g = f['geometry']
    polys = g['coordinates'] if g['type']=='MultiPolygon' else [g['coordinates']]
    for poly in polys:
        for ring in poly[:1]:
            lons = [p[0] for p in ring]
            shift = 360 if max(lons) <= 0 else 0
            pts = [proj(lo+shift, la) for lo, la in ring]
            xs=[p[0] for p in pts]; ys=[p[1] for p in pts]
            if max(xs) < -20 or min(xs) > W+20 or max(ys) < -20 or min(ys) > H+20: continue
            out=[]; last=None
            for x,y in pts:
                if last and abs(x-last[0])+abs(y-last[1]) < float(sys.argv[2]) if len(sys.argv)>2 else 1.6: continue
                out.append((x,y)); last=(x,y)
            if len(out) < 4: continue
            parts.append('M'+' '.join(f'{x:.0f},{y:.0f}' for x,y in out)+'Z')
print(json.dumps({'W':W,'H':round(H,1),'K':K,'d':''.join(parts)}))
