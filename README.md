# 台风实时路径追踪系统

基于真实台风数据 API 的实时路径追踪与预测可视化系统。

## 功能特性

- **实时数据**：自动获取当前活跃台风的实时数据
- **交互式地图**：历史路径（实线）+ 预报路径（虚线），按强度分色
- **预报概率锥**：显示路径不确定性区域
- **风圈可视化**：七级/十级风圈半径
- **实时观测面板**：位置、风速、气压、移动方向/速度
- **强度趋势图**：风速/气压双轴图表
- **时间轴动画**：播放、暂停、变速、拖拽
- **影响区域预警**：登陆预警和海域预警

## 数据源

- **实时数据**：浙江省水利厅台风 API (`https://typhoon.slt.zj.gov.cn/Api`)
- **地图底图**：CARTO 深色地图 + Leaflet
- **数据更新**：每3小时（与官方同步）

## 技术栈

| 组件 | 说明 |
|------|------|
| 地图引擎 | Leaflet 1.9.4 |
| 图表 | Chart.js 4.4 |
| 字体 | Noto Sans SC / JetBrains Mono |
| 架构 | 纯前端，直接调用公开 API |

## 本地预览

```bash
python -m http.server 8000
```

然后访问 `http://localhost:8000`。

## 部署到 GitHub Pages

### 方法一：网页上传

1. 登录 [github.com](https://github.com)，新建仓库（如 `typhoon-tracker`）
2. 上传所有文件（`index.html`、`css/`、`js/`、`README.md`）
3. 进入 `Settings` → `Pages` → `Source` 选 `main` 分支
4. 保存后等待 1-2 分钟，访问 `https://你的用户名.github.io/typhoon-tracker/`

### 方法二：命令行

```bash
git init
git add .
git commit -m "台风实时追踪系统"
git remote add origin https://github.com/你的用户名/typhoon-tracker.git
git push -u origin main
```

## 注意事项

- 网页需要联网才能获取台风实时数据
- API 支持 CORS，可直接从前端调用
- 当没有活跃台风时，页面会显示错误提示
- 数据更新频率取决于官方 API（通常每3小时）

## 文件结构

```
typhoon-tracker/
├── index.html          # 主页面
├── css/
│   └── style.css       # 样式
├── js/
│   ├── typhoon-data.js # API 数据获取与处理
│   └── app.js          # 地图、图表、交互逻辑
└── README.md           # 说明文档
```

## 浏览器兼容

Chrome / Edge / Firefox / Safari 最新版本。
