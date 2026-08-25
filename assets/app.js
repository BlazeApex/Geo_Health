// --- 1. UI Setup ---
const filterHtml = document.getElementById('filter-template').innerHTML;
const dataHtml = document.getElementById('data-template').innerHTML;

document.getElementById('desktop-controls').innerHTML = filterHtml + '<div class="border-t border-slate-800 pt-6 mt-6"></div>' + dataHtml;
document.getElementById('tab-filter').innerHTML = filterHtml;
document.getElementById('tab-data').innerHTML = dataHtml;

// --- 2. Mobile App Navigation ---
function switchTab(tabName) {
    document.querySelectorAll('.mobile-view-area').forEach(el => el.classList.remove('active'));
    document.querySelectorAll('.nav-btn').forEach(btn => {
        btn.classList.remove('text-blue-600');
        btn.classList.add('text-slate-400');
    });

    document.getElementById(`tab-${tabName}`).classList.add('active');
    const activeBtn = document.getElementById(`btn-tab-${tabName}`);
    if (activeBtn) {
        activeBtn.classList.add('text-blue-600');
        activeBtn.classList.remove('text-slate-400');
    }

    if (tabName === 'map') {
        setTimeout(() => map.invalidateSize(), 100);
    } else if (tabName === 'graphs') {
        resizeAllCharts();
    }
}

// --- 3. Leaflet Map Initialization ---
const map = L.map('map', { zoomControl: false }).setView([-19.0154, 29.1549], 7);
L.control.zoom({ position: 'bottomright' }).addTo(map);

const baseLayers = {
    "OpenStreetMap": L.tileLayer('https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png', { maxZoom: 19, attribution: '© OSM' }).addTo(map),
    "Esri Imagery": L.tileLayer('https://server.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer/tile/{z}/{y}/{x}', { attribution: 'Esri' })
};

// Initialize Heatmap Layer
let heatLayer = L.heatLayer([], { radius: 25, blur: 15, maxZoom: 12, minOpacity: 0.4 });
const overlays = {
    "Facility Heatmap": heatLayer
};

// Add Layer Control
L.control.layers(baseLayers, overlays, { position: 'topright' }).addTo(map);

let geojsonLayer = null;
let bufferLayerGroup = L.layerGroup().addTo(map);
let rawGeoJsonData = null;

// Chart Instances
let charts = {};

// --- 4. Fetch & Process GeoJSON ---
async function fetchGeoJSON() {
    try {
        const res = await fetch('data/facilities.geojson');
        rawGeoJsonData = await res.json();
        populateFilterDropdowns(rawGeoJsonData);
        processAndRender(rawGeoJsonData);
    } catch (err) {
        console.error("Error loading GeoJSON data:", err);
    }
}

function processAndRender(data) {
    if (geojsonLayer) map.removeLayer(geojsonLayer);
    bufferLayerGroup.clearLayers();

    const heatData = [];

    // Render 10 km Faint Red Catchment Buffer Areas and Collect Heatmap Points
    data.features.forEach(f => {
        if (f.geometry && f.geometry.type === 'Point') {
            const lat = f.geometry.coordinates[1];
            const lng = f.geometry.coordinates[0];
            
            // Collect points for Heatmap
            heatData.push([lat, lng, 1]); 

            L.circle([lat, lng], {
                radius: 10000, // 10 km range
                color: '#ef4444',
                weight: 1,
                fillColor: '#ef4444',
                fillOpacity: 0.12,
                dashArray: '4, 4'
            }).addTo(bufferLayerGroup);
        }
    });

    // Update Heatmap
    heatLayer.setLatLngs(heatData);

    // Render Markers
    geojsonLayer = L.geoJSON(data, {
        pointToLayer: function (feature, latlng) {
            const type = (feature.properties.amenity_type || '').toLowerCase();
            const color = type.includes('hospital') ? '#ef4444' : type.includes('clinic') ? '#10b981' : '#f59e0b';
            return L.circleMarker(latlng, { radius: 8, fillColor: color, color: '#ffffff', weight: 2, fillOpacity: 0.95 });
        },
        onEachFeature: function (feature, layer) {
            const p = feature.properties || {};
            layer.bindPopup(`
                <div class="font-sans">
                    <h3 class="font-bold text-slate-800 text-sm border-b pb-1">${p.name || 'Health Facility'}</h3>
                    <p class="text-xs text-blue-600 font-semibold mt-1">${p.amenity_type || 'N/A'}</p>
                    <p class="text-[11px] text-slate-500"><i class="fa-solid fa-location-dot mr-1"></i>${p.district || ''}, ${p.province || ''}</p>
                    <p class="text-[10px] text-rose-500 mt-2 font-medium bg-rose-50 p-1 rounded border border-rose-100">
                        <i class="fa-solid fa-circle-dot mr-1"></i>10km Catchment Active
                    </p>
                </div>
            `);
        }
    }).addTo(map);

    if (data.features.length > 0) {
        map.fitBounds(geojsonLayer.getBounds(), { padding: [30, 30] });
    }

    updateMetricsAndCharts(data.features);
}

// --- 5. Metrics & Visualizations ---
function updateMetricsAndCharts(features) {
    let hospitals = 0, clinics = 0, pharmacies = 0;
    let typeCounts = {};
    let provinceCounts = {};

    features.forEach(f => {
        const type = f.properties.amenity_type || 'Other';
        const prov = f.properties.province || 'Unknown';

        if (type.toLowerCase().includes('hospital')) hospitals++;
        else if (type.toLowerCase().includes('clinic')) clinics++;
        else if (type.toLowerCase().includes('pharmacy')) pharmacies++;

        typeCounts[type] = (typeCounts[type] || 0) + 1;
        provinceCounts[prov] = (provinceCounts[prov] || 0) + 1;
    });

    document.querySelectorAll('.val-total').forEach(el => el.innerText = features.length);
    document.querySelectorAll('.val-hospitals').forEach(el => el.innerText = hospitals);
    document.querySelectorAll('.val-clinics').forEach(el => el.innerText = clinics);
    document.querySelectorAll('.val-pharmacies').forEach(el => el.innerText = pharmacies);

    renderAllCharts(typeCounts, provinceCounts);
}

function renderAllCharts(typeCounts, provinceCounts) {
    const typeLabels = Object.keys(typeCounts);
    const typeValues = Object.values(typeCounts);
    const provLabels = Object.keys(provinceCounts);
    const provValues = Object.values(provinceCounts);

    const colors = ['#3b82f6', '#10b981', '#f59e0b', '#ef4444', '#8b5cf6'];
    Chart.defaults.font.family = 'Inter, sans-serif';

    createChart('lineChart', 'line', {
        labels: typeLabels,
        datasets: [{ label: 'Amenities', data: typeValues, borderColor: '#3b82f6', backgroundColor: 'rgba(59, 130, 246, 0.1)', fill: true, tension: 0.3 }]
    });

    createChart('pieChart', 'doughnut', {
        labels: typeLabels,
        datasets: [{ data: typeValues, backgroundColor: colors }]
    });

    createChart('barChart', 'bar', {
        labels: typeLabels,
        datasets: [{ label: 'Count', data: typeValues, backgroundColor: '#8b5cf6', borderRadius: 6 }]
    });

    createChart('radarChart', 'radar', {
        labels: provLabels.length ? provLabels : ['Region A'],
        datasets: [{ label: 'Provinces', data: provValues.length ? provValues : [0], backgroundColor: 'rgba(245, 158, 11, 0.2)', borderColor: '#f59e0b' }]
    });

    createChart('polarChart', 'polarArea', {
        labels: typeLabels,
        datasets: [{ data: typeValues, backgroundColor: colors }]
    });
}

function createChart(id, type, data) {
    const ctx = document.getElementById(id).getContext('2d');
    if (charts[id]) charts[id].destroy();
    charts[id] = new Chart(ctx, {
        type: type,
        data: data,
        options: { responsive: true, maintainAspectRatio: false, plugins: { legend: { display: type !== 'bar', position: 'bottom', labels: { boxWidth: 10, font: { size: 9 } } } } }
    });
}

function resizeAllCharts() {
    Object.values(charts).forEach(chart => chart.resize());
}

// --- 6. Filters ---
function populateFilterDropdowns(data) {
    const provinces = [...new Set(data.features.map(f => f.properties.province).filter(Boolean))];
    const districts = [...new Set(data.features.map(f => f.properties.district).filter(Boolean))];

    const provHtml = '<option value="all">All Provinces</option>' + provinces.map(p => `<option value="${p}">${p}</option>`).join('');
    const distHtml = '<option value="all">All Districts</option>' + districts.map(d => `<option value="${d}">${d}</option>`).join('');

    document.querySelectorAll('.filter-province').forEach(s => s.innerHTML = provHtml);
    document.querySelectorAll('.filter-district').forEach(s => s.innerHTML = distHtml);

    document.querySelectorAll('.filter-type, .filter-province, .filter-district').forEach(select => {
        select.addEventListener('change', applyFilters);
    });
}

// Added 'e' parameter to capture the specific dropdown the user interacted with 
// so mobile and desktop fields can sync correctly before the map filters.
function applyFilters(e) {
    if (e && e.target) {
        const val = e.target.value;
        if (e.target.classList.contains('filter-type')) document.querySelectorAll('.filter-type').forEach(s => s.value = val);
        if (e.target.classList.contains('filter-province')) document.querySelectorAll('.filter-province').forEach(s => s.value = val);
        if (e.target.classList.contains('filter-district')) document.querySelectorAll('.filter-district').forEach(s => s.value = val);
    }

    const type = document.querySelector('.filter-type').value;
    const province = document.querySelector('.filter-province').value;
    const district = document.querySelector('.filter-district').value;

    document.querySelectorAll('.filter-type').forEach(s => s.value = type);
    document.querySelectorAll('.filter-province').forEach(s => s.value = province);
    document.querySelectorAll('.filter-district').forEach(s => s.value = district);

    const filtered = rawGeoJsonData.features.filter(f => {
        const p = f.properties || {};
        const matchType = (type === 'all' || p.amenity_type === type);
        const matchProv = (province === 'all' || p.province === province);
        const matchDist = (district === 'all' || p.district === district);
        return matchType && matchProv && matchDist;
    });

    processAndRender({ type: "FeatureCollection", features: filtered });
}

function resetFilters() {
    document.querySelectorAll('.filter-type, .filter-province, .filter-district').forEach(s => s.value = 'all');
    processAndRender(rawGeoJsonData);
}

// --- 7. Export & Local File Operations ---
function exportData(format) {
    if (!rawGeoJsonData) return;
    
    // Add X (Longitude) and Y (Latitude) coords for GIS readiness
    const rows = rawGeoJsonData.features.map(f => ({
        Name: f.properties.name || "N/A",
        Type: f.properties.amenity_type || "N/A",
        Province: f.properties.province || "N/A",
        District: f.properties.district || "N/A",
        X: f.geometry.coordinates[0], 
        Y: f.geometry.coordinates[1]
    }));

    if (format === 'csv') {
        const ws = XLSX.utils.json_to_sheet(rows);
        const wb = XLSX.utils.book_new();
        XLSX.utils.book_append_sheet(wb, ws, "Health_Facilities");
        // Using SheetJS to output as CSV
        XLSX.writeFile(wb, "Zim_Health_Centers.csv", { bookType: "csv" });
    } else {
        const { jsPDF } = window.jspdf;
        const doc = new jsPDF();
        
        // Setup AutoTable headers and data
        const tableColumn = ["Facility Name", "Amenity Type", "Province", "District", "Longitude (X)", "Latitude (Y)"];
        const tableRows = rows.map(r => [r.Name, r.Type, r.Province, r.District, r.X.toFixed(5), r.Y.toFixed(5)]);

        // Load the provided logo for the PDF header
        const logoImg = new Image();
        logoImg.src = 'logo.jpg';
        
        logoImg.onload = function() {
            doc.addImage(logoImg, 'JPEG', 14, 10, 20, 20);
            renderPDFContent(doc, tableColumn, tableRows, 35);
        };
        
        logoImg.onerror = function() {
            // Fallback just in case local CORS blocks image rendering
            renderPDFContent(doc, tableColumn, tableRows, 20); 
        };
    }
}

function renderPDFContent(doc, headers, dataRows, startY) {
    doc.setFont("helvetica", "bold");
    doc.setFontSize(18);
    doc.setTextColor(30, 41, 59); // Slate-800
    doc.text("Zim Health Centers Geo Hub Report", 14, startY - 8);
    
    doc.setFont("helvetica", "normal");
    doc.setFontSize(10);
    doc.setTextColor(100, 116, 139); // Slate-500
    doc.text("Official Export • " + new Date().toLocaleDateString(), 14, startY - 2);

    doc.autoTable({
        head: [headers],
        body: dataRows,
        startY: startY + 5,
        theme: 'grid',
        styles: { fontSize: 9, cellPadding: 3, font: 'helvetica' },
        headStyles: { fillColor: [37, 99, 235], textColor: 255, fontStyle: 'bold' }, // Blue-600
        alternateRowStyles: { fillColor: [248, 250, 252] }, // Slate-50
    });
    
    doc.save("Zim_Health_Centers_Report.pdf");
}

function loadCustomGeoJSON(e) {
    const file = e.target.files[0];
    if (!file) return;
    const reader = new FileReader();
    reader.onload = function(evt) {
        try {
            rawGeoJsonData = JSON.parse(evt.target.result);
            populateFilterDropdowns(rawGeoJsonData);
            processAndRender(rawGeoJsonData);
        } catch (err) {
            alert("Invalid GeoJSON file format.");
        }
    };
    reader.readAsText(file);
}

function shareView() {
    if (navigator.share) {
        navigator.share({ title: 'Zim Health Centers Geo Hub', url: window.location.href });
    } else {
        navigator.clipboard.writeText(window.location.href);
        alert("Web app link copied to clipboard.");
    }
}

// Start
fetchGeoJSON();
window.addEventListener('resize', () => {
    map.invalidateSize();
    resizeAllCharts();
});