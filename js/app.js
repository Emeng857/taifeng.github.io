/* ============================================
   台风实时路径追踪系统
   主应用逻辑 - 使用真实 API 数据
   ============================================ */

(function() {
    'use strict';

    // ---------- 全局状态 ----------
    let map;
    let chart;
    let trackLayerGroup;
    let coneLayer;
    let radiusLayer;
    let currentMarkerLayer;
    let userLocationMarker = null;
    let activeIndex = 0;
    let isPlaying = false;
    let playSpeed = 1;
    let playTimer = null;
    
    // 数据存储
    let trackData = [];
    let currentPoint = null;
    let typhoonInfo = {};
    let impactAreas = [];
    let currentIndex = 0;
    let userLocation = null; // 用户位置信息

    // ---------- 初始化 ----------
    async function init() {
        // 显示加载状态
        showLoading(true);
        
        try {
            // 获取真实台风数据
            const result = await fetchTyphoonData();
            
            if (!result.success) {
                throw new Error(result.error || '数据加载失败');
            }
            
            // 更新全局数据
            trackData = result.trackData;
            currentIndex = result.currentIndex;
            currentPoint = result.currentPoint;
            typhoonInfo = result.typhoonInfo;
            impactAreas = result.impactAreas;
            activeIndex = currentIndex;
            
            // 初始化地图和UI
            initMap();
            drawTrack();
            drawForecastCone();
            drawWindRadius(currentPoint);
            drawCurrentMarker(currentPoint);
            fitBounds();
            renderForecastList();
            renderImpactList();
            initChart();
            initTimeline();
            updateObservation(currentPoint);
            updateUpdateTime();
            updateHeaderInfo();
            bindEvents();
            
            showLoading(false);
            
        } catch (error) {
            console.error('初始化失败:', error);
            showError(error.message);
            showLoading(false);
        }
    }

    // 显示/隐藏加载状态
    function showLoading(show) {
        let loader = document.getElementById('loadingOverlay');
        if (!loader) {
            loader = document.createElement('div');
            loader.id = 'loadingOverlay';
            loader.style.cssText = `
                position: fixed;
                top: 0; left: 0; right: 0; bottom: 0;
                background: rgba(10,14,26,0.9);
                display: flex;
                align-items: center;
                justify-content: center;
                z-index: 9999;
                color: var(--accent);
                font-size: 16px;
            `;
            loader.innerHTML = '<div>正在获取台风实时数据...</div>';
            document.body.appendChild(loader);
        }
        loader.style.display = show ? 'flex' : 'none';
    }

    // 显示错误
    function showError(message) {
        let errorDiv = document.getElementById('errorMessage');
        if (!errorDiv) {
            errorDiv = document.createElement('div');
            errorDiv.id = 'errorMessage';
            errorDiv.style.cssText = `
                position: fixed;
                top: 80px;
                left: 50%;
                transform: translateX(-50%);
                background: rgba(244,67,54,0.9);
                color: white;
                padding: 12px 24px;
                border-radius: 6px;
                z-index: 9998;
                font-size: 14px;
            `;
            document.body.appendChild(errorDiv);
        }
        errorDiv.textContent = '错误: ' + message;
        errorDiv.style.display = 'block';
        setTimeout(() => { errorDiv.style.display = 'none'; }, 5000);
    }

    // 更新头部信息
    function updateHeaderInfo() {
        const titleEl = document.querySelector('.typhoon-title h1');
        if (titleEl && typhoonInfo.nameCN) {
            titleEl.innerHTML = `台风 <span class="cn-name">${typhoonInfo.nameCN}</span> <span class="en-name">${typhoonInfo.nameEN}</span>`;
        }
        
        const metaEl = document.querySelector('.typhoon-meta');
        if (metaEl && typhoonInfo.number) {
            const year = typhoonInfo.year || new Date().getFullYear();
            metaEl.innerHTML = `
                <span class="meta-tag">编号 ${typhoonInfo.number}</span>
                <span class="meta-sep">|</span>
                <span class="meta-tag">${year}年 活跃中</span>
                <span class="meta-sep">|</span>
                <span class="live-badge"><span class="live-dot"></span>实时追踪中</span>
            `;
        }
    }

    // ============================================
    // 地图
    // ============================================
    function initMap() {
        map = L.map('map', {
            center: [currentPoint?.lat || 25, currentPoint?.lon || 125],
            zoom: 6,
            minZoom: 3,
            maxZoom: 18,
            zoomControl: false,
            attributionControl: false
        });

        // 添加缩放控件到右侧
        L.control.zoom({ position: 'topright' }).addTo(map);

        // 中文地图底图 - 使用高德地图瓦片
        const normalLayer = L.tileLayer(
            'https://webrd0{s}.is.autonavi.com/appmaptile?lang=zh_cn&size=1&scale=1&style=8&x={x}&y={y}&z={z}', {
            subdomains: '1234',
            maxZoom: 18,
            attribution: '高德地图'
        });

        // 卫星图层
        const satelliteLayer = L.tileLayer(
            'https://webst0{s}.is.autonavi.com/appmaptile?style=6&x={x}&y={y}&z={z}', {
            subdomains: '1234',
            maxZoom: 18,
            attribution: '高德卫星'
        });

        // 默认使用普通地图
        normalLayer.addTo(map);

        // 图层切换控件
        const baseLayers = {
            "地图": normalLayer,
            "卫星": satelliteLayer
        };
        L.control.layers(baseLayers, null, { position: 'topright', collapsed: true }).addTo(map);

        trackLayerGroup = L.layerGroup().addTo(map);

        // 添加定位按钮
        addLocateButton();

        // 尝试自动定位
        locateUser();
    }

    // 添加定位按钮
    function addLocateButton() {
        const locateControl = L.control({ position: 'topright' });
        locateControl.onAdd = function() {
            const div = L.DomUtil.create('div', 'leaflet-bar leaflet-control locate-btn');
            div.innerHTML = `
                <a href="#" title="定位我的位置" style="
                    width: 30px;
                    height: 30px;
                    display: flex;
                    align-items: center;
                    justify-content: center;
                    background: var(--bg-card);
                    color: var(--accent);
                    font-size: 16px;
                    text-decoration: none;
                    border-radius: 4px;
                    border: 1px solid var(--border);
                ">📍</a>
            `;
            div.onclick = function(e) {
                e.preventDefault();
                locateUser();
            };
            return div;
        };
        locateControl.addTo(map);
    }

    // 定位用户位置
    function locateUser() {
        if (!navigator.geolocation) {
            showError('您的浏览器不支持地理定位');
            return;
        }

        navigator.geolocation.getCurrentPosition(
            (position) => {
                const lat = position.coords.latitude;
                const lng = position.coords.longitude;
                const accuracy = position.coords.accuracy;

                userLocation = { lat, lng, accuracy };

                // 移除旧标记
                if (userLocationMarker) {
                    map.removeLayer(userLocationMarker);
                }

                // 添加用户位置标记
                const userIcon = L.divIcon({
                    className: 'user-location-marker',
                    html: `
                        <div style="
                            width: 16px;
                            height: 16px;
                            background: #00d4ff;
                            border: 3px solid #fff;
                            border-radius: 50%;
                            box-shadow: 0 0 10px rgba(0,212,255,0.6);
                            position: relative;
                        ">
                            <div style="
                                position: absolute;
                                top: 50%;
                                left: 50%;
                                transform: translate(-50%, -50%);
                                width: 4px;
                                height: 4px;
                                background: #fff;
                                border-radius: 50%;
                            "></div>
                        </div>
                    `,
                    iconSize: [16, 16],
                    iconAnchor: [8, 8]
                });

                userLocationMarker = L.marker([lat, lng], { icon: userIcon, zIndexOffset: 2000 }).addTo(map);

                // 添加精度圆
                L.circle([lat, lng], {
                    radius: accuracy,
                    color: '#00d4ff',
                    weight: 1,
                    opacity: 0.3,
                    fillColor: '#00d4ff',
                    fillOpacity: 0.1
                }).addTo(map);

                // 反向地理编码获取地址
                reverseGeocode(lat, lng);

                // 平移到用户位置
                map.setView([lat, lng], 10);
            },
            (error) => {
                let msg = '定位失败';
                switch(error.code) {
                    case error.PERMISSION_DENIED: msg = '用户拒绝了定位请求'; break;
                    case error.POSITION_UNAVAILABLE: msg = '位置信息不可用'; break;
                    case error.TIMEOUT: msg = '定位请求超时'; break;
                }
                showError(msg);
            },
            {
                enableHighAccuracy: true,
                timeout: 10000,
                maximumAge: 60000
            }
        );
    }

    // 反向地理编码 - 使用高德 API
    async function reverseGeocode(lat, lng) {
        try {
            // 使用高德地图逆地理编码 API（无需 key 的公开接口）
            const response = await fetch(
                `https://restapi.amap.com/v3/geocode/regeo?output=json&location=${lng},${lat}&key=YOUR_KEY_HERE`
            );

            // 由于需要 API key，我们使用备用方案：显示坐标信息
            updateUserLocationInfo(lat, lng);

        } catch (e) {
            updateUserLocationInfo(lat, lng);
        }
    }

    // 更新用户位置信息到面板
    function updateUserLocationInfo(lat, lng) {
        // 显示位置面板
        const locationPanel = document.getElementById('locationPanel');
        if (locationPanel) {
            locationPanel.style.display = 'block';
            locationPanel.classList.add('visible');
        }

        // 更新坐标显示
        const userCoords = document.getElementById('userCoords');
        if (userCoords) {
            userCoords.textContent = `${lat.toFixed(4)}°N, ${lng.toFixed(4)}°E`;
        }

        // 计算与台风中心的距离
        if (currentPoint) {
            const distance = calcDistance(lat, lng, currentPoint.lat, currentPoint.lon);
            const distanceEl = document.getElementById('distanceToTyphoon');
            if (distanceEl) {
                distanceEl.textContent = `${Math.round(distance)} km`;
            }

            // 计算相对位置（方向）
            const bearing = calcBearing(currentPoint.lat, currentPoint.lon, lat, lng);
            const direction = bearingToCN(bearing);
            const relativeEl = document.getElementById('relativePosition');
            if (relativeEl) {
                relativeEl.textContent = `台风${direction}方向`;
            }
        }

        // 在地图上添加 popup
        if (userLocationMarker) {
            userLocationMarker.bindPopup(`
                <div style="font-family: var(--font-sans); font-size: 12px;">
                    <div style="font-weight: bold; color: var(--accent); margin-bottom: 4px;">📍 我的位置</div>
                    <div>纬度: ${lat.toFixed(4)}°N</div>
                    <div>经度: ${lng.toFixed(4)}°E</div>
                    ${currentPoint ? `
                    <div style="margin-top: 4px; color: var(--text-secondary);">
                        距台风中心: ${Math.round(calcDistance(lat, lng, currentPoint.lat, currentPoint.lon))} km
                    </div>
                    ` : ''}
                </div>
            `).openPopup();
        }
    }

    function drawTrack() {
        trackLayerGroup.clearLayers();

        // 历史路径（实线）
        const obsEnd = Math.min(activeIndex, currentIndex);
        for (let i = 1; i <= obsEnd; i++) {
            const prev = trackData[i - 1];
            const curr = trackData[i];
            if (prev && curr) {
                L.polyline(
                    [[prev.lat, prev.lon], [curr.lat, curr.lon]],
                    {
                        color: curr.level?.color || '#00d4ff',
                        weight: 3,
                        opacity: 0.85
                    }
                ).addTo(trackLayerGroup);
            }
        }

        // 预报路径（虚线）
        if (activeIndex > currentIndex) {
            for (let i = currentIndex + 1; i <= activeIndex && i < trackData.length; i++) {
                const prev = trackData[i - 1];
                const curr = trackData[i];
                if (prev && curr) {
                    L.polyline(
                        [[prev.lat, prev.lon], [curr.lat, curr.lon]],
                        {
                            color: curr.level?.color || '#ffb300',
                            weight: 2.5,
                            opacity: 0.7,
                            dashArray: '8,6'
                        }
                    ).addTo(trackLayerGroup);
                }
            }
        }

        // 节点标记
        for (let i = 0; i <= activeIndex && i < trackData.length; i++) {
            const p = trackData[i];
            if (!p) continue;
            
            const nodeIcon = L.divIcon({
                className: 'typhoon-node-wrapper',
                html: `<div class="typhoon-node" style="background:${p.level?.color || '#00d4ff'}"></div>`,
                iconSize: [12, 12],
                iconAnchor: [6, 6]
            });

            const marker = L.marker([p.lat, p.lon], { icon: nodeIcon }).addTo(trackLayerGroup);
            marker.bindPopup(buildPopup(p), {
                maxWidth: 260,
                className: 'typhoon-popup'
            });
        }
    }

    function drawForecastCone() {
        if (coneLayer) {
            map.removeLayer(coneLayer);
        }

        if (activeIndex < currentIndex) return;

        const fcPoints = trackData.filter(p => p.type === 'forecast');
        if (fcPoints.length === 0) return;

        const startPt = trackData[currentIndex];
        if (!startPt) return;

        const allPoints = [startPt, ...fcPoints];
        const leftPoints = [];
        const rightPoints = [];

        for (let i = 0; i < allPoints.length; i++) {
            const p = allPoints[i];
            const hoursFromNow = (p.index - currentIndex) * 3; // 3小时间隔
            const radius = hoursFromNow <= 0 ? 30 : Math.min(50 + hoursFromNow * 3, 300);

            let bearing = 0;
            if (i < allPoints.length - 1) {
                bearing = calcBearing(p.lat, p.lon, allPoints[i + 1].lat, allPoints[i + 1].lon);
            } else if (i > 0) {
                bearing = calcBearing(allPoints[i - 1].lat, allPoints[i - 1].lon, p.lat, p.lon);
            }

            const left = offsetPoint(p.lat, p.lon, bearing - 90, radius);
            const right = offsetPoint(p.lat, p.lon, bearing + 90, radius);
            leftPoints.push(left);
            rightPoints.push(right);
        }

        const coneLatLngs = [...leftPoints, ...rightPoints.reverse()];

        coneLayer = L.polygon(coneLatLngs, {
            color: '#ffb300',
            weight: 1,
            opacity: 0.4,
            fillColor: '#ffb300',
            fillOpacity: 0.08,
            dashArray: '4,4'
        }).addTo(map);
    }

    function drawWindRadius(point) {
        if (radiusLayer) {
            map.removeLayer(radiusLayer);
        }
        radiusLayer = L.layerGroup().addTo(map);

        if (point.r7 > 0) {
            L.circle([point.lat, point.lon], {
                radius: point.r7 * 1000,
                color: '#00d4ff',
                weight: 1.5,
                opacity: 0.5,
                fillColor: '#00d4ff',
                fillOpacity: 0.06,
                dashArray: '6,4'
            }).addTo(radiusLayer).bindTooltip('七级风圈 ' + point.r7 + 'km', { sticky: true });
        }

        if (point.r10 > 0) {
            L.circle([point.lat, point.lon], {
                radius: point.r10 * 1000,
                color: '#ffb300',
                weight: 1.5,
                opacity: 0.6,
                fillColor: '#ffb300',
                fillOpacity: 0.1,
                dashArray: '4,3'
            }).addTo(radiusLayer).bindTooltip('十级风圈 ' + point.r10 + 'km', { sticky: true });
        }
    }

    function drawCurrentMarker(point) {
        if (currentMarkerLayer) {
            map.removeLayer(currentMarkerLayer);
        }

        const icon = L.divIcon({
            className: 'current-marker-wrapper',
            html: '<div class="typhoon-marker-current"></div>',
            iconSize: [40, 40],
            iconAnchor: [20, 20]
        });

        currentMarkerLayer = L.marker([point.lat, point.lon], { icon: icon, zIndexOffset: 1000 }).addTo(map);
        currentMarkerLayer.bindPopup(buildPopup(point), {
            maxWidth: 260,
            className: 'typhoon-popup'
        });
    }

    function fitBounds() {
        const points = trackData.map(p => [p.lat, p.lon]);
        if (points.length > 0) {
            map.fitBounds(points, { padding: [60, 60] });
        }
    }

    function buildPopup(p) {
        const typeLabel = p.type === 'observed' ? '观测' : '预报';
        return `
            <div class="popup-title">${p.time} · ${typeLabel}</div>
            <div class="popup-row"><span class="popup-label">中心位置</span><span class="popup-value">${p.lat.toFixed(2)}°N, ${p.lon.toFixed(2)}°E</span></div>
            <div class="popup-row"><span class="popup-label">强度等级</span><span class="popup-value" style="color:${p.level?.color || '#fff'}">${p.level?.name || p.strong}</span></div>
            <div class="popup-row"><span class="popup-label">最大风速</span><span class="popup-value">${p.wind} m/s</span></div>
            <div class="popup-row"><span class="popup-label">中心气压</span><span class="popup-value">${p.pressure} hPa</span></div>
            <div class="popup-row"><span class="popup-label">移动方向</span><span class="popup-value">${p.bearingCN}</span></div>
            <div class="popup-row"><span class="popup-label">移动速度</span><span class="popup-value">${p.moveSpeed} km/h</span></div>
            ${p.r7 > 0 ? `<div class="popup-row"><span class="popup-label">七级风圈</span><span class="popup-value">半径 ${p.r7} km</span></div>` : ''}
            ${p.r10 > 0 ? `<div class="popup-row"><span class="popup-label">十级风圈</span><span class="popup-value">半径 ${p.r10} km</span></div>` : ''}
        `;
    }

    // ============================================
    // 侧边栏
    // ============================================
    function renderForecastList() {
        const container = document.getElementById('forecastList');
        if (!container) return;
        container.innerHTML = '';

        const startIdx = Math.max(0, currentIndex - 3);
        const endIdx = Math.min(trackData.length - 1, currentIndex + 8);

        for (let i = startIdx; i <= endIdx; i++) {
            const p = trackData[i];
            if (!p) continue;
            
            const row = document.createElement('div');
            let cls = 'forecast-row ' + (p.type === 'observed' ? 'fc-observed' : 'fc-forecast');
            if (i === activeIndex) cls += ' active';
            row.className = cls;

            const timeShort = p.time.substring(5, 16); // MM-DD HH:MM
            const posStr = `${p.lat.toFixed(1)}°N ${p.lon.toFixed(1)}°E`;

            row.innerHTML = `
                <span class="fc-time">${timeShort}</span>
                <span class="fc-pos">${posStr}</span>
                <span class="fc-intensity">
                    <span class="fc-dot" style="background:${p.level?.color || '#00d4ff'}"></span>
                    <span class="fc-wind">${p.wind}</span>
                    <span class="fc-label">${p.level?.short || 'TD'}</span>
                </span>
            `;

            row.addEventListener('click', () => setActiveIndex(i));
            container.appendChild(row);
        }
    }

    function renderImpactList() {
        const container = document.getElementById('impactList');
        if (!container) return;
        container.innerHTML = '';
        
        if (!impactAreas || impactAreas.length === 0) {
            container.innerHTML = '<div style="color:var(--text-muted);font-size:12px;padding:10px;">暂无预警信息</div>';
            return;
        }
        
        impactAreas.forEach(area => {
            const item = document.createElement('div');
            item.className = 'impact-item';
            item.innerHTML = `
                <div class="impact-icon level-${area.level}">${area.level === 'red' ? '红' : area.level === 'orange' ? '橙' : '蓝'}</div>
                <div class="impact-text">
                    <div class="impact-region">${area.region} <span style="font-size:10px;color:var(--text-muted)">· ${area.levelText}</span></div>
                    <div class="impact-detail">${area.detail}</div>
                </div>
            `;
            container.appendChild(item);
        });
    }

    // ============================================
    // 观测面板
    // ============================================
    function updateObservation(point) {
        if (!point) return;
        
        const obsPosition = document.getElementById('obsPosition');
        const obsWind = document.getElementById('obsWind');
        const obsPressure = document.getElementById('obsPressure');
        const obsDir = document.getElementById('obsDir');
        const obsSpeed = document.getElementById('obsSpeed');
        const obsRadius7 = document.getElementById('obsRadius7');
        const intensityBadge = document.getElementById('intensityBadge');
        
        if (obsPosition) obsPosition.textContent = `${point.lat.toFixed(2)}°N, ${point.lon.toFixed(2)}°E`;
        if (obsWind) obsWind.textContent = `${point.wind} m/s`;
        if (obsPressure) obsPressure.textContent = `${point.pressure} hPa`;
        if (obsDir) obsDir.textContent = point.bearingCN || '--';
        if (obsSpeed) obsSpeed.textContent = `${point.moveSpeed} km/h`;
        if (obsRadius7) obsRadius7.textContent = `${point.r7 || 0} km`;
        
        if (intensityBadge) {
            intensityBadge.textContent = point.level?.name || point.strong || '未知';
            const color = point.level?.color || '#00d4ff';
            intensityBadge.style.background = color;
            intensityBadge.style.boxShadow = `0 0 16px ${color}66`;
        }
    }

    function updateUpdateTime() {
        const now = new Date();
        const pad = n => String(n).padStart(2, '0');
        const str = `${now.getFullYear()}-${pad(now.getMonth()+1)}-${pad(now.getDate())} ${pad(now.getHours())}:${pad(now.getMinutes())}:${pad(now.getSeconds())}`;
        const el = document.getElementById('updateTime');
        if (el) el.textContent = str;
    }

    // ============================================
    // 强度图表
    // ============================================
    function initChart() {
        const ctx = document.getElementById('intensityChart');
        if (!ctx) return;

        const labels = trackData.map(p => p.time.substring(5, 16));
        const windData = trackData.map(p => p.wind);
        const pressureData = trackData.map(p => p.pressure);

        const verticalLinePlugin = {
            id: 'currentLine',
            afterDraw: function(chartInstance) {
                if (!chartInstance.chartArea) return;
                const c = chartInstance.ctx;
                const xScale = chartInstance.scales.x;
                if (!xScale) return;
                const x = xScale.getPixelForValue(currentIndex);

                c.save();
                c.beginPath();
                c.setLineDash([4, 4]);
                c.moveTo(x, chartInstance.chartArea.top);
                c.lineTo(x, chartInstance.chartArea.bottom);
                c.strokeStyle = 'rgba(0,212,255,0.5)';
                c.lineWidth = 1;
                c.stroke();

                c.fillStyle = 'rgba(0,212,255,0.9)';
                c.font = '9px "JetBrains Mono", monospace';
                c.textAlign = 'center';
                c.fillText('当前', x, chartInstance.chartArea.top - 4);
                c.restore();
            }
        };

        chart = new Chart(ctx, {
            type: 'line',
            data: {
                labels: labels,
                datasets: [
                    {
                        label: '最大风速 (m/s)',
                        data: windData,
                        borderColor: '#00d4ff',
                        backgroundColor: 'rgba(0,212,255,0.08)',
                        borderWidth: 2,
                        fill: true,
                        tension: 0.3,
                        pointRadius: 0,
                        pointHoverRadius: 5,
                        yAxisID: 'y'
                    },
                    {
                        label: '中心气压 (hPa)',
                        data: pressureData,
                        borderColor: '#ffb300',
                        backgroundColor: 'transparent',
                        borderWidth: 2,
                        borderDash: [5, 3],
                        fill: false,
                        tension: 0.3,
                        pointRadius: 0,
                        pointHoverRadius: 5,
                        yAxisID: 'y1'
                    }
                ]
            },
            options: {
                responsive: true,
                maintainAspectRatio: false,
                interaction: { mode: 'index', intersect: false },
                plugins: {
                    legend: {
                        display: true,
                        position: 'bottom',
                        labels: {
                            color: '#9aa5c1',
                            font: { size: 10 },
                            boxWidth: 16,
                            boxHeight: 2
                        }
                    }
                },
                scales: {
                    x: {
                        ticks: { color: '#5a6585', font: { size: 9 }, maxRotation: 0, maxTicksLimit: 8 },
                        grid: { color: 'rgba(42,53,86,0.4)', drawBorder: false }
                    },
                    y: {
                        position: 'left',
                        beginAtZero: true,
                        max: 80,
                        ticks: { color: '#00d4ff', font: { size: 9 }, callback: v => v + ' m/s' },
                        grid: { color: 'rgba(42,53,86,0.3)', drawBorder: false }
                    },
                    y1: {
                        position: 'right',
                        reverse: true,
                        min: 900,
                        max: 1010,
                        ticks: { color: '#ffb300', font: { size: 9 }, callback: v => v + 'hPa' },
                        grid: { drawOnChartArea: false }
                    }
                }
            },
            plugins: [verticalLinePlugin]
        });
    }

    // ============================================
    // 时间轴
    // ============================================
    function initTimeline() {
        const track = document.getElementById('timelineTrack');
        const markers = document.getElementById('timelineMarkers');
        if (!track || !markers) return;

        const total = trackData.length - 1;
        markers.innerHTML = '';
        
        trackData.forEach((p, i) => {
            const marker = document.createElement('div');
            marker.className = 'tl-marker' + (i % 4 === 0 ? ' major' : '');
            marker.style.left = `${(i / total) * 100}%`;
            markers.appendChild(marker);
        });

        updateTimelineUI();
        bindTimelineDrag();
    }

    function updateTimelineUI() {
        const total = trackData.length - 1;
        const pct = total > 0 ? (activeIndex / total) * 100 : 0;

        const progress = document.getElementById('timelineProgress');
        const thumb = document.getElementById('timelineThumb');
        const time = document.getElementById('tlTime');
        
        if (progress) progress.style.width = pct + '%';
        if (thumb) thumb.style.left = pct + '%';
        if (time && trackData[activeIndex]) {
            time.textContent = trackData[activeIndex].time + ' UTC+8';
        }
    }

    function bindTimelineDrag() {
        const track = document.getElementById('timelineTrack');
        if (!track) return;
        
        let isDragging = false;

        function getPctFromEvent(e) {
            const rect = track.getBoundingClientRect();
            const clientX = e.touches ? e.touches[0].clientX : e.clientX;
            let pct = (clientX - rect.left) / rect.width;
            return Math.max(0, Math.min(1, pct));
        }

        function handleMove(e) {
            if (!isDragging) return;
            const pct = getPctFromEvent(e);
            const total = trackData.length - 1;
            const idx = Math.round(pct * total);
            if (idx !== activeIndex) setActiveIndex(idx);
        }

        track.addEventListener('mousedown', (e) => {
            isDragging = true;
            const pct = getPctFromEvent(e);
            const total = trackData.length - 1;
            setActiveIndex(Math.round(pct * total));
            e.preventDefault();
        });

        document.addEventListener('mousemove', handleMove);
        document.addEventListener('mouseup', () => { isDragging = false; });

        track.addEventListener('touchstart', (e) => {
            isDragging = true;
            const pct = getPctFromEvent(e);
            const total = trackData.length - 1;
            setActiveIndex(Math.round(pct * total));
            e.preventDefault();
        });
        document.addEventListener('touchmove', handleMove);
        document.addEventListener('touchend', () => { isDragging = false; });
    }

    function setActiveIndex(idx) {
        idx = Math.max(0, Math.min(trackData.length - 1, idx));
        if (idx === activeIndex) return;

        activeIndex = idx;
        const point = trackData[activeIndex];

        drawTrack();
        drawForecastCone();
        drawWindRadius(point);

        if (activeIndex === currentIndex) {
            drawCurrentMarker(point);
        } else if (currentMarkerLayer) {
            map.removeLayer(currentMarkerLayer);
            currentMarkerLayer = null;
        }

        updateTimelineUI();
        updateObservation(point);
        renderForecastList();
    }

    // ============================================
    // 播放控制
    // ============================================
    function togglePlay() {
        isPlaying = !isPlaying;
        const playIcon = document.getElementById('playIcon');
        const pauseIcon = document.getElementById('pauseIcon');

        if (isPlaying) {
            if (playIcon) playIcon.style.display = 'none';
            if (pauseIcon) pauseIcon.style.display = 'block';
            startPlayback();
        } else {
            if (playIcon) playIcon.style.display = 'block';
            if (pauseIcon) pauseIcon.style.display = 'none';
            stopPlayback();
        }
    }

    function startPlayback() {
        if (activeIndex >= trackData.length - 1) setActiveIndex(0);

        const baseInterval = 800;
        const interval = baseInterval / playSpeed;

        playTimer = setInterval(() => {
            if (activeIndex >= trackData.length - 1) {
                stopPlayback();
                const playIcon = document.getElementById('playIcon');
                const pauseIcon = document.getElementById('pauseIcon');
                if (playIcon) playIcon.style.display = 'block';
                if (pauseIcon) pauseIcon.style.display = 'none';
                isPlaying = false;
                return;
            }
            setActiveIndex(activeIndex + 1);
        }, interval);
    }

    function stopPlayback() {
        if (playTimer) {
            clearInterval(playTimer);
            playTimer = null;
        }
    }

    // ============================================
    // 事件绑定
    // ============================================
    function bindEvents() {
        const playBtn = document.getElementById('playBtn');
        if (playBtn) playBtn.addEventListener('click', togglePlay);

        document.querySelectorAll('.speed-btn').forEach(btn => {
            btn.addEventListener('click', () => {
                document.querySelectorAll('.speed-btn').forEach(b => b.classList.remove('active'));
                btn.classList.add('active');
                playSpeed = parseFloat(btn.dataset.speed);
                if (isPlaying) {
                    stopPlayback();
                    startPlayback();
                }
            });
        });

        setInterval(updateUpdateTime, 1000);

        window.addEventListener('resize', () => {
            if (map) map.invalidateSize();
        });
    }

    // ============================================
    // 启动
    // ============================================
    if (document.readyState === 'loading') {
        document.addEventListener('DOMContentLoaded', init);
    } else {
        init();
    }

})();
