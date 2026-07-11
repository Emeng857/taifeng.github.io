/* ============================================
   台风实时数据获取模块
   数据源：浙江水利厅台风 API
   ============================================ */

// API 基础地址
const API_BASE = 'https://typhoon.slt.zj.gov.cn/Api';

// 强度等级定义
const INTENSITY_LEVELS = {
    TD:        { name: '热带低压',   short: 'TD',  color: '#4A90D9', minWind: 0,    maxWind: 17.1 },
    TS:        { name: '热带风暴',   short: 'TS',  color: '#00B8D4', minWind: 17.2, maxWind: 24.4 },
    STS:       { name: '强热带风暴', short: 'STS', color: '#4CAF50', minWind: 24.5, maxWind: 32.6 },
    TY:        { name: '台风',       short: 'TY',  color: '#FFB300', minWind: 32.7, maxWind: 41.4 },
    STY:       { name: '强台风',     short: 'STY', color: '#F44336', minWind: 41.5, maxWind: 50.9 },
    SuperTY:   { name: '超强台风',   short: '超',  color: '#AB47BC', minWind: 51.0, maxWind: 999  }
};

// 根据风速获取强度等级
function getIntensityLevel(windSpeed) {
    for (const key of ['SuperTY', 'STY', 'TY', 'STS', 'TS', 'TD']) {
        const level = INTENSITY_LEVELS[key];
        if (windSpeed >= level.minWind && windSpeed <= level.maxWind) {
            return { ...level, key };
        }
    }
    return { ...INTENSITY_LEVELS.TD, key: 'TD' };
}

// 风向角度转中文
function bearingToCN(bearing) {
    const dirs = ['正北','东北偏北','东北','东北偏东','正东','东南偏东','东南','东南偏南',
                  '正南','西南偏南','西南','西南偏西','正西','西北偏西','西北','西北偏北'];
    const idx = Math.round(bearing / 22.5) % 16;
    return dirs[idx];
}

// 计算两点间方位角
function calcBearing(lat1, lon1, lat2, lon2) {
    const φ1 = lat1 * Math.PI / 180;
    const φ2 = lat2 * Math.PI / 180;
    const Δλ = (lon2 - lon1) * Math.PI / 180;
    const y = Math.sin(Δλ) * Math.cos(φ2);
    const x = Math.cos(φ1) * Math.sin(φ2) - Math.sin(φ1) * Math.cos(φ2) * Math.cos(Δλ);
    return (Math.atan2(y, x) * 180 / Math.PI + 360) % 360;
}

// 计算两点距离(km)
function calcDistance(lat1, lon1, lat2, lon2) {
    const R = 6371;
    const dLat = (lat2 - lat1) * Math.PI / 180;
    const dLon = (lon2 - lon1) * Math.PI / 180;
    const a = Math.sin(dLat/2) * Math.sin(dLat/2) +
              Math.cos(lat1 * Math.PI / 180) * Math.cos(lat2 * Math.PI / 180) *
              Math.sin(dLon/2) * Math.sin(dLon/2);
    return R * 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1-a));
}

// 从一点按方位角偏移指定距离
function offsetPoint(lat, lon, bearing, distKm) {
    const R = 6371;
    const δ = distKm / R;
    const θ = bearing * Math.PI / 180;
    const φ1 = lat * Math.PI / 180;
    const λ1 = lon * Math.PI / 180;
    const φ2 = Math.asin(Math.sin(φ1) * Math.cos(δ) + Math.cos(φ1) * Math.sin(δ) * Math.cos(θ));
    const λ2 = λ1 + Math.atan2(Math.sin(θ) * Math.sin(δ) * Math.cos(φ1),
                               Math.cos(δ) - Math.sin(φ1) * Math.sin(φ2));
    return [φ2 * 180 / Math.PI, λ2 * 180 / Math.PI];
}

// 解析风圈半径字符串 "280|180|220|180" -> 最大半径
function parseRadius(radiusStr) {
    if (!radiusStr) return 0;
    const parts = radiusStr.split('|').map(Number);
    return Math.max(...parts, 0);
}

// 转换 API 数据为内部格式
function convertApiData(typhoonInfo) {
    const trackData = [];
    
    // 处理历史路径点
    if (typhoonInfo.points && Array.isArray(typhoonInfo.points)) {
        typhoonInfo.points.forEach((point, index) => {
            const wind = parseFloat(point.speed) || 0;
            const level = getIntensityLevel(wind);
            
            trackData.push({
                index: index,
                time: point.time,
                lat: parseFloat(point.lat),
                lon: parseFloat(point.lng),
                wind: wind,
                gust: Math.round(wind * 1.4),
                pressure: parseFloat(point.pressure) || 1000,
                r7: parseRadius(point.radius7),
                r10: parseRadius(point.radius10),
                r12: parseRadius(point.radius12),
                type: 'observed',
                strong: point.strong,
                power: point.power,
                movedirection: point.movedirection,
                movespeed: parseFloat(point.movespeed) || 0,
                level: level
            });
        });
    }
    
    // 计算移动方向和速度
    trackData.forEach((p, i) => {
        if (i > 0) {
            const prev = trackData[i - 1];
            const bearing = calcBearing(prev.lat, prev.lon, p.lat, p.lon);
            const dist = calcDistance(prev.lat, prev.lon, p.lat, p.lon);
            p.bearing = bearing;
            p.bearingCN = bearingToCN(bearing);
            // 3小时间隔
            p.moveSpeed = p.movespeed || Math.round(dist / 3 * 10) / 10;
        } else {
            p.bearing = 0;
            p.bearingCN = p.movedirection || '--';
            p.moveSpeed = p.movespeed || 0;
        }
    });
    
    return trackData;
}

// 获取预报点（使用中国中央气象台的预报）
function getForecastPoints(typhoonInfo, currentIndex) {
    const forecastPoints = [];
    
    if (!typhoonInfo.points || !typhoonInfo.points[currentIndex]) return forecastPoints;
    
    const currentPoint = typhoonInfo.points[currentIndex];
    if (!currentPoint.forecast) return forecastPoints;
    
    // 找到中国中央气象台的预报
    const chinaForecast = currentPoint.forecast.find(f => f.tm === '中国');
    if (!chinaForecast || !chinaForecast.forecastpoints) return forecastPoints;
    
    chinaForecast.forecastpoints.forEach((point, idx) => {
        if (idx === 0) return; // 跳过第一个点（与当前点相同）
        
        const wind = parseFloat(point.speed) || 0;
        const level = getIntensityLevel(wind);
        
        forecastPoints.push({
            index: currentIndex + idx,
            time: point.time,
            lat: parseFloat(point.lat),
            lon: parseFloat(point.lng),
            wind: wind,
            gust: Math.round(wind * 1.4),
            pressure: parseFloat(point.pressure) || 1000,
            r7: 300, // 预报点默认风圈
            r10: 150,
            type: 'forecast',
            strong: point.strong,
            power: point.power,
            level: level,
            bearing: 0,
            bearingCN: '--',
            moveSpeed: 0
        });
    });
    
    return forecastPoints;
}

// 生成影响区域预警
function generateImpactAreas(typhoonInfo) {
    const areas = [];
    
    if (typhoonInfo.land && typhoonInfo.land.length > 0) {
        typhoonInfo.land.forEach(land => {
            areas.push({
                region: land.landaddress,
                level: 'red',
                levelText: '红色预警',
                detail: land.info || '台风已登陆，请注意防范'
            });
        });
    }
    
    // 根据台风位置添加预警区域
    const currentLat = parseFloat(typhoonInfo.centerlat);
    const currentLon = parseFloat(typhoonInfo.centerlng);
    
    if (currentLat > 20 && currentLat < 35 && currentLon > 110 && currentLon < 130) {
        areas.push({
            region: '东海海域',
            level: 'orange',
            levelText: '橙色预警',
            detail: '未来24小时海上风力可达10-12级，船舶需回港避风'
        });
        areas.push({
            region: '台湾海峡',
            level: 'orange',
            levelText: '橙色预警',
            detail: '受台风外围影响，风力较强，需注意航行安全'
        });
    }
    
    return areas;
}

// 导出数据（将由 app.js 调用）
let trackData = [];
let currentIndex = 0;
let currentPoint = null;
let typhoonInfo = {};

// 异步获取台风数据
async function fetchTyphoonData() {
    try {
        // 1. 获取活跃台风列表
        const activityResponse = await fetch(`${API_BASE}/TyhoonActivity`);
        if (!activityResponse.ok) {
            throw new Error('获取台风列表失败');
        }
        
        const activeTyphoons = await activityResponse.json();
        if (!activeTyphoons || activeTyphoons.length === 0) {
            throw new Error('当前没有活跃台风');
        }
        
        // 找到巴威或第一个活跃台风
        const targetTyphoon = activeTyphoons.find(t => t.enname === 'BAVI') || activeTyphoons[0];
        
        // 2. 获取台风详细信息
        const infoResponse = await fetch(`${API_BASE}/TyphoonInfo/${targetTyphoon.tfid}`);
        if (!infoResponse.ok) {
            throw new Error('获取台风详情失败');
        }
        
        const typhoonData = await infoResponse.json();
        
        // 3. 处理数据
        typhoonInfo = {
            nameCN: typhoonData.name,
            nameEN: typhoonData.enname,
            number: typhoonData.tfid,
            year: new Date().getFullYear(),
            formed: typhoonData.starttime,
            isActive: typhoonData.isactive === '1',
            centerLat: parseFloat(typhoonData.centerlat),
            centerLng: parseFloat(typhoonData.centerlng),
            land: typhoonData.land || []
        };
        
        // 4. 转换路径数据
        const observedPoints = convertApiData(typhoonData);
        
        // 找到最新观测点索引
        currentIndex = observedPoints.length - 1;
        
        // 5. 获取预报点
        const forecastPoints = getForecastPoints(typhoonData, currentIndex);
        
        // 6. 合并数据
        trackData = [...observedPoints, ...forecastPoints];
        
        // 7. 重新计算索引
        trackData.forEach((p, i) => { p.index = i; });
        
        // 8. 设置当前点
        currentPoint = observedPoints[currentIndex] || trackData[0];
        
        // 9. 生成影响区域
        const impactAreas = generateImpactAreas(typhoonData);
        
        return {
            success: true,
            trackData,
            currentIndex,
            currentPoint,
            typhoonInfo,
            impactAreas
        };
        
    } catch (error) {
        console.error('获取台风数据失败:', error);
        return {
            success: false,
            error: error.message
        };
    }
}
