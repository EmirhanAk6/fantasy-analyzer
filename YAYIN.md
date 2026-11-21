# Siteyi Yayına Alma (Render + Supabase)

Herkese açık, şifresiz, salt okunur site. Bilgisayardan gönderilen **tüm ligler** sitedeki açılır menüde görünür;
ilk açılışta DÜZGÜN LİG (37808) seçilidir.

```
Bilgisayarın (baslat.bat)            Supabase (veritabanı)          Render (site)
Yahoo + NBA + ESPN verisini   ──►    hazır veriyi saklar     ◄──    sadece okur, gösterir
15 dk'da bir hesaplar, gönderir                                     https://....onrender.com
```

- Yahoo girişin ve çerezlerin **bilgisayarında kalır**, buluta hiç gitmez.
- Bilgisayar kapalıyken site açık kalır, son gönderilen veriyi gösterir; açılınca güncellenir.
- Sadece değişen veri gönderilir.

---

## 1. Supabase: veritabanı

1. https://supabase.com → GitHub ile giriş → **New project**
   - Name: `duzgun-lig`, Region: **Central EU (Frankfurt)**
   - Database Password: **sadece harf ve rakamlardan** oluşan güçlü bir şifre (özel karakter adreste sorun çıkarır). Bir yere kaydet.
2. Proje açılınca üstteki **Connect** düğmesi → **Session pooler** satırındaki adresi kopyala
   (`postgresql://postgres.xxxx:[YOUR-PASSWORD]@aws-....pooler.supabase.com:5432/postgres`).
   `[YOUR-PASSWORD]` yerine şifreni yaz. **Direct connection'ı kullanma**: o IPv6'dır, Render bağlanamaz.

Bu adres = **SUPABASE ADRESİ** (aşağıda iki yerde kullanılacak). Kimseyle paylaşma, GitHub'a koyma.

## 2. Bilgisayar: veriyi gönder

1. Güncel kodu al: `git checkout main` ve `git pull`
2. `.env` dosyasının sonuna ekle:
   ```
   PUBLISH_DATABASE_URL=SUPABASE ADRESİ
   PUBLISH_LEAGUE_ID=37808
   ```
   Birden fazla lig için virgülle ayır: `PUBLISH_LEAGUE_ID=37808,12345,67890` (ayrıntı: aşağıda "Lig ekleme / kaldırma").
3. Proje klasöründe bir kez çalıştır (tabloları kurar ve ilk veriyi gönderir):
   ```
   python -m app.publish --migrate
   ```
   `✅ Lig 37808: ... kayıt gönderildi` görmelisin. ⚠️ satırı varsa (ör. Yahoo girişi) önce onu düzelt.
4. Bundan sonra `baslat.bat` açık olduğu sürece veri **15 dakikada bir otomatik** gönderilir
   (konsolda `📤 Yayın: ...` satırları).

## 3. Render: site

1. https://render.com → **GitHub ile giriş** → **New** → **Web Service** → `fantasy-analyzer` reposunu seç
   (görünmüyorsa "Configure GitHub" ile Render'a repo izni ver).
2. Ayarlar:
   - Language: **Docker** (Dockerfile'ı kendisi bulur)
   - Branch: `main`, Region: **Frankfurt**
   - Instance Type: **Free**
3. **Environment Variables** bölümüne iki değişken ekle:
   | Key | Value |
   |---|---|
   | `PUBLIC_LEAGUE_ID` | `37808` |
   | `DATABASE_URL` | SUPABASE ADRESİ |
4. **Create Web Service** → ilk derleme birkaç dakika sürer → üstte `https://<isim>.onrender.com` adresi çıkar. Site bu.

`main`'e her push'ta Render siteyi kendiliğinden yeniden yayınlar.

## Lig ekleme / kaldırma

- **Eklemek:** `.env`'deki `PUBLISH_LEAGUE_ID` satırına lig ID'sini virgülle ekle, `baslat.bat`'ı yeniden başlat
  (ya da hemen göndermek için `python -m app.publish`). Render'da bir şey değiştirmek gerekmez; lig bir dakika içinde menüde görünür.
- **Hangi ligler eklenebilir:** Veri senin Yahoo girişinle çekilir. Yahoo, ligin takımlarını ve kadrolarını sana gösteriyorsa
  (üyesi olduğun ligler ve herkese açık ligler) eklenebilir; üyesi olmadığın özel ligler eklenemez.
  Denemek için bilgisayardaki panelde menüden **➕ ID ile lig aç**: kadrolar geliyorsa yayına da gider.
- **Kaldırmak:** ID'yi `PUBLISH_LEAGUE_ID`'den sil, sonra `python -m app.publish --remove LIG_ID` (sitedeki kayıtlarını siler).
- Oyuncu istatistikleri ve geçmiş liglerden bağımsızdır, bir kez gönderilir; her lig için sadece kadro, lig adı ve eşleşmeler gider.
  Bir ligde hata olursa (ör. Yahoo erişim vermedi) diğer ligler gönderilmeye devam eder, hata konsolda `⚠️` ile yazılır.
- `PUBLIC_LEAGUE_ID` (Render) sadece ilk açılışta seçili ligi belirler.

## Bilmen gerekenler

- **Uyku:** Render'ın ücretsiz planında site 15 dk ziyaret almazsa uyur; sonraki ilk açılış yaklaşık 1 dakika sürer.
  Sürekli açık olması için Render'da ücretli plana geçmek gerekir.
- **Kendi alan adın (isteğe bağlı):** Render → servis → **Settings → Custom Domains** → alan adını ekle,
  Render'ın verdiği DNS kaydını (CNAME) alan adını aldığın firmanın panelinde gir.
- **Yayındaki sitede:** menüde sadece yayına gönderilmiş ligler var (ID ile lig açılamaz), şifre yok, sadece okuma yapılabilir; aynı adresten dakikada 240'tan fazla istek engellenir.
  Oyuncu geçmişi grafiği, bilgisayardaki panelde veritabanı (`DATABASE_URL`) açıksa gösterilir.
- **Sorun giderme:**
  - Site "Veri henüz yayınlanmadı" diyorsa → bilgisayarda 2. adımı yap, `baslat.bat` açık mı bak.
  - Render loglarında bağlantı hatası → `DATABASE_URL` Session pooler adresi mi, şifre doğru mu?
  - Elle göndermek için: `python -m app.publish`
