// Only project-owned rows are portable. Never copy application settings or license data.
use super::*;
use serde_json::Value;
use std::collections::{BTreeMap, HashSet};
use tauri_plugin_dialog::DialogExt;

const SETTINGS: [&str; 4] = ["canvas", "layout", "calibration", "paintPalette"];
const MAX_ARCHIVE: usize = 256 * 1024 * 1024;
fn err(e: impl std::fmt::Display) -> String {
    e.to_string()
}

// Identifiers are literals from this inventory, never supplied by the file.
macro_rules! inventory {
    ($name:ident, $table:literal, $($field:ident:$ty:ty),+) => {
        #[derive(Serialize, Deserialize, FromRow, Debug, PartialEq)]
        #[serde(deny_unknown_fields)]
        struct $name { $($field: $ty),+ }

        impl $name {
            async fn read(conn: &mut sqlx::SqliteConnection, id: i64) -> Result<Vec<Self>, String> {
                sqlx::query_as::<_, Self>(concat!(
                    "SELECT * FROM ", $table, " WHERE project_id=? ORDER BY id"
                ))
                .bind(id)
                .fetch_all(conn)
                .await
                .map_err(err)
            }

            async fn insert(&self, conn: &mut sqlx::SqliteConnection, id: i64) -> Result<(), String> {
                let fields = [$(stringify!($field)),+];
                let sql = format!(
                    "INSERT INTO {} (project_id,{}) VALUES (?{})",
                    $table, fields.join(","), ",?".repeat(fields.len())
                );
                let inserted = sqlx::query(&sql)
                    .bind(id)
                    $(.bind(&self.$field))+
                    .execute(conn)
                    .await
                    .map_err(err)?;
                if inserted.rows_affected() != 1 {
                    return Err(format!("Failed to restore a row in {}", $table));
                }
                Ok(())
            }
        }
    }
}

inventory!(
    Palette,
    "palettes",
    palette_id: String,
    name: String,
    is_active: i64,
    is_default: i64,
    colors: String,
    created_at: Option<String>
);
inventory!(
    Pin,
    "pinned_colors",
    color_id: String,
    hex: String,
    r_value: f64,
    g_value: f64,
    b_value: f64,
    notes: Option<String>,
    sort_order: i64,
    created_at: Option<String>
);
inventory!(
    Calibration,
    "calibrations",
    calibration_data: String,
    scale: Option<String>,
    unit: Option<String>,
    image_width: Option<i64>,
    image_height: Option<i64>,
    created_at: Option<String>,
    modified_at: Option<String>
);
inventory!(
    Canvas,
    "canvas_settings",
    settings_data: String,
    created_at: Option<String>,
    modified_at: Option<String>
);

#[derive(Serialize, Deserialize, Debug, PartialEq)]
#[serde(deny_unknown_fields)]
pub struct Study {
    id: i64,
    name: String,
    created_at: Option<String>,
    modified_at: Option<String>,
    thumbnail: Option<String>,
    palettes: Vec<Palette>,
    pins: Vec<Pin>,
    calibrations: Vec<Calibration>,
    canvases: Vec<Canvas>,
    settings: BTreeMap<String, Value>,
}
fn raster(src: &str) -> bool {
    let Some((mime, data)) = src.split_once(";base64,") else {
        return false;
    };
    matches!(
        mime,
        "data:image/jpeg"
            | "data:image/png"
            | "data:image/webp"
            | "data:image/gif"
            | "data:image/bmp"
            | "data:image/tiff"
            | "data:image/avif"
            | "data:image/heic"
            | "data:image/heif"
    ) && !data.is_empty()
        && base64::engine::general_purpose::STANDARD
            .decode(data)
            .is_ok()
}
async fn embed(src: &str) -> Result<String, String> {
    if src.starts_with("data:") {
        return Ok(src.to_string());
    }
    read_image_file_as_data_url(Path::new(src), MAX_IMAGE_FILE_BYTES).await
}
impl Study {
    async fn portable(&mut self) -> Result<(), String> {
        let mut thumb = self.thumbnail.take();
        if let Some(canvas) = self.settings.get_mut("canvas") {
            for field in ["referenceImage", "surfaceImage"] {
                if let Some(path) = canvas[field].as_str() {
                    let src = embed(path).await?;
                    // The gallery already falls back to the reference. Avoid storing the same photo twice.
                    if field == "referenceImage" && thumb.as_deref() == Some(path) {
                        thumb = None
                    }
                    canvas[field] = Value::String(src);
                }
            }
        }
        if let Some(path) = thumb {
            self.thumbnail = Some(embed(&path).await?)
        }
        self.validate()
    }
    fn validate(&self) -> Result<(), String> {
        if self.id <= 0
            || self.name.trim().is_empty()
            || self.thumbnail.as_deref().is_some_and(|v| !raster(v))
            || self.canvases.len() > 1
        {
            return Err("Invalid project metadata or thumbnail".into());
        }
        for (key, v) in &self.settings {
            if !SETTINGS.contains(&key.as_str()) || !v.is_object() {
                return Err("Unexpected project setting".into());
            }
        }
        for key in ["referenceImage", "surfaceImage"] {
            if let Some(v) = self.settings.get("canvas").and_then(|c| c.get(key)) {
                if !v.is_null() && !v.as_str().is_some_and(raster) {
                    return Err("Missing embedded artwork".into());
                }
            }
        }
        let mut ids = HashSet::new();
        for p in &self.palettes {
            let colors: Vec<Value> = serde_json::from_str(&p.colors).map_err(err)?;
            if p.palette_id.is_empty()
                || !ids.insert(&p.palette_id)
                || !matches!(p.is_active, 0 | 1)
                || !matches!(p.is_default, 0 | 1)
                || colors
                    .iter()
                    .any(|c| !c["id"].is_string() || !c["displayName"].is_string())
            {
                return Err("Invalid project palette".into());
            }
        }
        ids.clear();
        for p in &self.pins {
            if p.color_id.is_empty()
                || !ids.insert(&p.color_id)
                || p.hex.len() != 7
                || !p.hex.starts_with('#')
                || !p.hex[1..].bytes().all(|b| b.is_ascii_hexdigit())
                || [p.r_value, p.g_value, p.b_value]
                    .iter()
                    .any(|v| !(0.0..=255.0).contains(v))
            {
                return Err("Invalid pinned color".into());
            }
        }
        for raw in self
            .calibrations
            .iter()
            .map(|r| &r.calibration_data)
            .chain(self.canvases.iter().map(|r| &r.settings_data))
        {
            if !serde_json::from_str::<Value>(raw).map_err(err)?.is_object() {
                return Err("Invalid canvas or calibration data".into());
            }
        }
        Ok(())
    }
}
async fn snapshot(pool: &SqlitePool) -> Result<Vec<Study>, String> {
    let mut tx = pool.begin().await.map_err(err)?;
    let projects = sqlx::query_as::<_, ProjectInfo>("SELECT * FROM projects ORDER BY id")
        .fetch_all(&mut *tx)
        .await
        .map_err(err)?;
    let mut result = vec![];
    for p in projects {
        let id = p.id;
        let mut settings = BTreeMap::new();
        for key in SETTINGS {
            let raw: Option<String> =
                sqlx::query_scalar("SELECT value FROM app_settings WHERE key=?")
                    .bind(format!("project:{id}:{key}"))
                    .fetch_optional(&mut *tx)
                    .await
                    .map_err(err)?;
            if let Some(text) = raw {
                settings.insert(key.to_owned(), serde_json::from_str(&text).map_err(err)?);
            }
        }
        result.push(Study {
            id,
            name: p.name,
            created_at: p.created_at,
            modified_at: p.modified_at,
            thumbnail: p.thumbnail,
            palettes: Palette::read(&mut tx, id).await?,
            pins: Pin::read(&mut tx, id).await?,
            calibrations: Calibration::read(&mut tx, id).await?,
            canvases: Canvas::read(&mut tx, id).await?,
            settings,
        });
    }
    tx.commit().await.map_err(err)?;
    let mut size = 0;
    for study in &mut result {
        study
            .portable()
            .await
            .map_err(|e| format!("{} — {e}", study.name))?;
        size += serde_json::to_vec(study).map_err(err)?.len();
        if size > MAX_ARCHIVE {
            return Err("Archive exceeds 256 MiB".into());
        }
    }
    Ok(result)
}

#[derive(Serialize, Deserialize, Debug, PartialEq)]
pub struct Plan {
    next: i64,
    names: Vec<String>,
    imported: Vec<i64>,
}
async fn plan(conn: &mut sqlx::SqliteConnection, checksum: &str) -> Result<Plan, String> {
    if checksum.len() != 64 || !checksum.bytes().all(|c| c.is_ascii_hexdigit()) {
        return Err("Invalid archive identifier".into());
    }
    let next = sqlx::query_scalar(
        "SELECT COALESCE((SELECT seq FROM sqlite_sequence WHERE name='projects'),0)+1",
    )
    .fetch_one(&mut *conn)
    .await
    .map_err(err)?;
    let names = sqlx::query_scalar("SELECT name FROM projects ORDER BY id")
        .fetch_all(&mut *conn)
        .await
        .map_err(err)?;
    let imported = sqlx::query_scalar(
        "SELECT CAST(a.value AS INTEGER) FROM projects p
         JOIN app_settings a ON a.key='project:'||p.id||':archive:'||? ORDER BY p.id",
    )
    .bind(checksum)
    .fetch_all(conn)
    .await
    .map_err(err)?;
    Ok(Plan {
        next,
        names,
        imported,
    })
}
async fn restore(
    pool: &SqlitePool,
    checksum: &str,
    expected: Plan,
    studies: Vec<Study>,
    occupied: HashSet<i64>,
) -> Result<(), String> {
    let mut seen = HashSet::new();
    for s in &studies {
        s.validate()?;
        if !seen.insert(s.id) || expected.imported.contains(&s.id) {
            return Err("Duplicate study".into());
        }
    }
    let mut tx = pool.begin().await.map_err(err)?;
    if plan(&mut tx, checksum).await? != expected {
        return Err("The gallery changed. Review the backup again.".into());
    }
    let mut names: HashSet<_> = expected.names.iter().map(|n| n.to_lowercase()).collect();
    // A tray can survive removal of the SQLite database. Never adopt that tray.
    let mut next = expected.next;
    for s in studies {
        while occupied.contains(&next) {
            next += 1;
        }
        let mut name = s.name.clone();
        let mut copy = 1;
        while !names.insert(name.to_lowercase()) {
            name = format!("{} (recovered {copy})", s.name);
            copy += 1
        }
        let id = sqlx::query(
            "INSERT INTO projects(id,name,created_at,modified_at,thumbnail) VALUES(?,?,?,?,?)",
        )
        .bind(next)
        .bind(name)
        .bind(s.created_at)
        .bind(s.modified_at)
        .bind(s.thumbnail)
        .execute(&mut *tx)
        .await
        .map_err(err)?
        .last_insert_rowid();
        if id != next {
            return Err("Project numbering changed".into());
        }
        next += 1;
        for row in s.palettes {
            row.insert(&mut tx, id).await?
        }
        for row in s.pins {
            row.insert(&mut tx, id).await?
        }
        for row in s.calibrations {
            row.insert(&mut tx, id).await?
        }
        for row in s.canvases {
            row.insert(&mut tx, id).await?
        }
        for (k, v) in s
            .settings
            .into_iter()
            .chain([(format!("archive:{checksum}"), Value::from(s.id))])
        {
            let inserted = sqlx::query("INSERT INTO app_settings(key,value) VALUES (?,?)")
                .bind(format!("project:{id}:{k}"))
                .bind(v.to_string())
                .execute(&mut *tx)
                .await
                .map_err(err)?;
            if inserted.rows_affected() != 1 {
                return Err("Setting was not restored".into());
            }
        }
    }
    tx.commit().await.map_err(err)
}
#[tauri::command]
pub async fn cw_project_snapshot(
    app: tauri::AppHandle,
    db: tauri::State<'_, DbState>,
) -> Result<Vec<Study>, String> {
    snapshot(db.get_pool(&app).await?).await
}
#[tauri::command]
pub async fn cw_project_plan(
    app: tauri::AppHandle,
    db: tauri::State<'_, DbState>,
    checksum: String,
    studies: Vec<Study>,
) -> Result<Plan, String> {
    for study in studies {
        study.validate()?;
    }
    let mut conn = db.get_pool(&app).await?.acquire().await.map_err(err)?;
    plan(&mut conn, &checksum).await
}
#[tauri::command]
pub async fn cw_project_restore(
    app: tauri::AppHandle,
    db: tauri::State<'_, DbState>,
    checksum: String,
    expected: Plan,
    studies: Vec<Study>,
    occupied: HashSet<i64>,
) -> Result<(), String> {
    restore(
        db.get_pool(&app).await?,
        &checksum,
        expected,
        studies,
        occupied,
    )
    .await
}
async fn save(path: &Path, text: &str) -> Result<(), String> {
    use tokio::io::AsyncWriteExt;
    let mut out = tokio::fs::OpenOptions::new()
        .write(true)
        .create_new(true)
        .open(path)
        .await
        .map_err(|e| format!("Choose a new file name. {e}"))?;
    let result = async {
        out.write_all(text.as_bytes()).await.map_err(err)?;
        out.sync_all().await.map_err(err)?;
        if tokio::fs::read(path).await.map_err(err)? != text.as_bytes() {
            return Err("File verification failed".to_string());
        }
        Ok(())
    }
    .await;
    drop(out);
    if result.is_err() {
        let _ = tokio::fs::remove_file(path).await;
    }
    result
}
#[tauri::command]
pub async fn cw_project_write(
    app: tauri::AppHandle,
    text: String,
) -> Result<Option<String>, String> {
    if text.len() > MAX_ARCHIVE {
        return Err("Archive exceeds 256 MiB".into());
    }
    let Some(file) = app
        .dialog()
        .file()
        .add_filter("ColorWizard studies", &["cwstudio"])
        .set_file_name("ColorWizard.cwstudio")
        .blocking_save_file()
    else {
        return Ok(None);
    };
    let path = file.into_path().map_err(err)?;
    if path.extension().and_then(|e| e.to_str()) != Some("cwstudio") {
        return Err("Choose a .cwstudio filename".into());
    }
    save(&path, &text).await?;
    Ok(Some(path.display().to_string()))
}

#[cfg(test)]
mod tests {
    use super::*;
    use serde_json::json;
    const HASH: &str = "0123456789abcdef0123456789abcdef0123456789abcdef0123456789abcdef";
    async fn seeded(dir: &Path) -> Result<SqlitePool, String> {
        let pool = init_pool_at(&dir.join("source.db")).await?;
        let path = dir.join("study.png");
        std::fs::write(&path, include_bytes!("../../icons/32x32.png")).unwrap();
        sqlx::query("INSERT INTO projects(name,thumbnail) VALUES ('Lake',?)")
            .bind(path.to_str())
            .execute(&pool)
            .await
            .map_err(err)?;
        let canvas = json!({"referenceImage":path,"surfaceImage":path,"referenceOpacity":0.75});
        for (key, value) in [
            ("canvas", canvas),
            ("layout", json!({"simpleMode":false})),
            ("calibration", json!({"measurementLayer":{"lines":[]}})),
            ("paintPalette", json!({"selectedPaintIds":["blue"]})),
        ] {
            sqlx::query("INSERT INTO app_settings VALUES (?,?)")
                .bind(format!("project:1:{key}"))
                .bind(value.to_string())
                .execute(&pool)
                .await
                .map_err(err)?;
        }
        sqlx::query("INSERT INTO app_settings VALUES ('unrelated','private')")
            .execute(&pool)
            .await
            .map_err(err)?;
        sqlx::query("INSERT INTO canvas_settings(project_id,settings_data) VALUES(1,'{}')")
            .execute(&pool)
            .await
            .map_err(err)?;
        sqlx::query(
            "INSERT INTO calibrations(project_id,calibration_data,unit) VALUES(1,'{}','cm')",
        )
        .execute(&pool)
        .await
        .map_err(err)?;
        save_palettes_in_pool(&pool,1,r#"[{"id":"p","name":"Sky","isActive":true,"colors":[{"id":"blue","displayName":"Blue"}]}]"#).await?;
        save_pinned_colors_in_pool(
            &pool,
            1,
            r##"[{"id":"b","hex":"#112233","rgb":{"r":17,"g":34,"b":51},"label":"Night"}]"##,
        )
        .await?;
        Ok(pool)
    }
    async fn preview(pool: &SqlitePool) -> Result<Plan, String> {
        let mut conn = pool.acquire().await.map_err(err)?;
        plan(&mut conn, HASH).await
    }
    #[tokio::test]
    async fn round_trip_offline() -> Result<(), String> {
        let tmp = super::super::tests::TempDbPath::new("portable");
        let source = seeded(&tmp.dir).await?;
        let original = snapshot(&source).await?;
        let text = serde_json::to_string(&original).unwrap();
        assert!(!text.contains("private") && !text.contains("study.png"));
        assert!(text.contains("data:image/png;base64,") && text.contains("Night"));
        let backup = tmp.dir.join("file.cwstudio");
        save(&backup, &text).await?;
        assert!(save(&backup, "replacement").await.is_err());
        std::fs::remove_file(tmp.dir.join("study.png")).unwrap();
        assert!(snapshot(&source).await.is_err());
        let target = init_pool_at(&tmp.db_file).await?;
        let loaded = serde_json::from_slice(&std::fs::read(backup).unwrap()).unwrap();
        restore(
            &target,
            HASH,
            preview(&target).await?,
            loaded,
            HashSet::new(),
        )
        .await?;
        target.close().await;
        let reopened = init_pool_at(&tmp.db_file).await?;
        assert_eq!(snapshot(&reopened).await?, original);
        let again = preview(&reopened).await?;
        assert_eq!(again.imported, vec![1]);
        assert!(restore(&reopened, HASH, again, original, HashSet::new())
            .await
            .is_err());
        assert_eq!(snapshot(&reopened).await?.len(), 1);
        Ok(())
    }
    #[tokio::test]
    async fn rollback_and_conflict() -> Result<(), String> {
        let tmp = super::super::tests::TempDbPath::new("conflicts");
        let source = seeded(&tmp.dir).await?;
        let target = init_pool_at(&tmp.db_file).await?;
        let stale = preview(&target).await?;
        sqlx::query("INSERT INTO projects (name) VALUES ('Lake')")
            .execute(&target)
            .await
            .map_err(err)?;
        assert!(restore(
            &target,
            HASH,
            stale,
            snapshot(&source).await?,
            HashSet::new()
        )
        .await
        .is_err());
        let mut damaged = snapshot(&source).await?;
        damaged[0].settings.get_mut("canvas").unwrap()["referenceImage"] =
            json!("/foreign/file.jpg");
        assert!(restore(
            &target,
            HASH,
            preview(&target).await?,
            damaged,
            HashSet::new()
        )
        .await
        .is_err());
        sqlx::query("CREATE TRIGGER stop_restore BEFORE INSERT ON app_settings WHEN NEW.key LIKE '%:layout' BEGIN SELECT RAISE(ABORT,'full'); END").execute(&target).await.map_err(err)?;
        assert!(restore(
            &target,
            HASH,
            preview(&target).await?,
            snapshot(&source).await?,
            HashSet::new()
        )
        .await
        .is_err());
        assert_eq!(preview(&target).await?.names, vec!["Lake"]);
        for table in [
            "app_settings",
            "palettes",
            "pinned_colors",
            "canvas_settings",
            "calibrations",
        ] {
            let count: i64 = sqlx::query_scalar(&format!("SELECT count(*) FROM {table}"))
                .fetch_one(&target)
                .await
                .map_err(err)?;
            assert_eq!(count, 0);
        }
        sqlx::query("DROP TRIGGER stop_restore")
            .execute(&target)
            .await
            .map_err(err)?;
        restore(
            &target,
            HASH,
            preview(&target).await?,
            snapshot(&source).await?,
            HashSet::from([2, 3]),
        )
        .await?;
        let projects = snapshot(&target).await?;
        assert_eq!(projects[1].id, 4);
        assert_eq!(projects[1].name, "Lake (recovered 1)");
        assert!(projects[0].pins.is_empty());
        assert_eq!(projects[1].pins.len(), 1);
        assert_eq!(projects[1].settings.len(), 4);
        Ok(())
    }
}
