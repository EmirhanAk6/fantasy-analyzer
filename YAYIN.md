# Siteyi Yayına Alma (Render + Supabase)

Herkese açık, şifresiz site. Açılışta **başlangıç sayfası** var: ziyaretçi bir Yahoo lig ID'si (ya da lig adresi) girer,
panel o ligle açılır (adres `...onrender.com/?lig=12345`, paylaşılabilir). Senin ligin başlangıç sayfasında listelenmez,
ID'sini bilen açar. Ziyaretçi siteyi tekrar açınca en son kaldığı lig ve sekme açılır; görünüm, filtre ve sıralama seçimleri de hatırlanır.

```
Ziyaretçi lig ID girer ──► Site isteği Supabase'e yazar ──► Bilgisayarın (20 sn'de bir bakar)
                                                             Yahoo'dan okur: herkese açıksa gönderir,
Site "hazırlanıyor…" gösterir ◄────────────────────────────  özelse "açılamadı" yazar
```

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

## Ziyaretçilerin açtığı ligler

- Lig senin Yahoo girişinle okunur: **herkese açık (public)** ligler açılır, üyesi olmadığın **özel** ligler "açılamadı" der.
- İşleyen senin bilgisayarın: `baslat.bat` kapalıyken istekler sırada bekler, site "beklenenden uzun sürüyor" der; açınca işlenir.
- Açılan ligler, son 7 gün içinde biri açtığı sürece 15 dk'da bir güncellenir; açılmayan ligin verisi son hâliyle kalır.
- Menüde ziyaretçinin kendi açtığı ligler (tarayıcısında) ve öne çıkan ligler görünür; başkalarının açtığı ligler listelenmez.
- Sınırlar (kötüye kullanıma karşı, `app/config.py`): bir adresten saatte 10 yeni lig, sırada en fazla 30, toplam 300 lig.
- İlk kurulumda (bu sürüme geçerken) bir kez `python -m app.publish --migrate` çalıştır: istek tablosunu Supabase'de kurar.

## Güncelle düğmesi

Yayındaki her ligin sayfasında "Son güncelleme: 12 dk önce" ve **Güncelle** düğmesi vardır. Basılınca istek Supabase'e yazılır,
bilgisayarın (20 sn'de bir bakar) ligin kadro ve eşleşmelerini Yahoo'dan yeniden okuyup gönderir; sayfa kendiliğinden yenilenir.

- Bilgisayarın açık, uyanık ve `baslat.bat` çalışıyor olmalı. Kapalıysa site "Yayıncı şu an kapalı" der (kapandıktan en fazla
  3 dk sonra anlaşılır); istek sırada bekler, açınca işlenir.
- Düğmeye herkes basabilir; bir lig en fazla 2 dakikada bir güncellenir. Oyuncu istatistikleri 15 dakikada bir yenilenmeye devam eder.
- "Yahoo'dan yeni veri alınamadı" diyorsa konsola bak; Yahoo oturumu kapandıysa `python -m app.sources.yahoo_bot --login`.
- Bu sürüme geçerken: Render tabloları açılışta kendisi kurar. Sonra bilgisayarda kodu güncelle (`git pull`) ve `baslat.bat`'ı yeniden başlat.

## Takas oylaması (sadece DÜZGÜN LİG)

Lig üyeleri, senin açtığın takasları kişisel linkleriyle oylar. Oylama 24 saat sürer ya da herkes oy verince biter;
gereken onay **kullanılan oy sayısına** göre kademelidir: 9-10 oy → 4 onay, 6-8 oy → 3 onay, 5 ve altı → 2 onay
(Yönetim sayfasında **Geçme kuralı** bölümünden değiştirilebilir). Oylama açıkken kimse (sen de) kimin ne oy verdiğini ve onay/veto sayılarını göremez.

Kurulum (bir kez):
1. Bilgisayarda `.env` dosyasına ekle (maç kayıtları yayına gitsin): `VOTE_LEAGUE_ID=37808`
2. Proje klasöründe çalıştır (oylama tablolarını Supabase'de kurar): `python -m app.publish --migrate`
3. Render → servis → **Environment** → iki değişken ekle:
   | Key | Value |
   |---|---|
   | `VOTE_LEAGUE_ID` | `37808` |
   | `ADMIN_KEY` | uzun, tahmin edilemez bir anahtar (ör. `python -c "import secrets; print(secrets.token_urlsafe(24))"`) |
4. Sitede `?lig=37808#yonetim` adresini aç, `ADMIN_KEY`'i gir. Anahtar bu tarayıcıda saklanır; **🔑 Yönetim** sekmesi menüde görünür.

Kullanım:
- **Linkler:** Yönetim sayfasında her takım için görünen adı yaz, **Link oluştur** → **Mesajı kopyala** → Yahoo Messenger'dan
  o kişiye **özel mesajla** gönder. Lig sohbetine atma: linki alan, sahibinin adına oy verir. Linkler kalıcıdır.
  Sunucu linkin kendisini saklamaz (sadece özetini); linkler sadece onları ürettiğin tarayıcıda kopyalanabilir.
  Kaybolan ya da sızan linki **Yenile** ile değiştir, eskisi çalışmaz olur.
- **Cihaz kilidi:** Link ilk açıldığı cihaza (tarayıcıya) bağlanır, başka cihazda çalışmaz. Bir cihazdan da sadece bir takımın
  linki kullanılabilir. Bu yüzden başkalarının linkini kendin açma (senin tarayıcına bağlanır). Telefonunu değiştiren ya da tarayıcı
  verisini silen için Yönetim sayfasında **Cihazı sıfırla**. Gizli sekme ya da başka tarayıcı yeni cihaz sayılır; bunu yakalamak için
  aynı ağdan gelen oylar oylama bitince sonuçta "⚠ aynı ağ" diye işaretlenir (aynı evde ya da aynı mobil operatörde olmak da buna yol açabilir).
- **Oylama açmak:** **⚖️ Takas Analizi** → iki takımı ve verdikleri oyuncuları seç → **🗳️ Oylamaya aç**.
  O anki istatistikler, son maçlar, sakatlıklar ve lig sırası etkisi oylamaya kaydedilir. Çıkan duyuruyu lig sohbetine at.
- **Geçme kuralı:** Yönetim sayfasında "Kullanılan oy en az → Gereken onay" satırları. Kural oylama açılırken oylamaya sabitlenir;
  değiştirmek sadece bundan sonra açılan oylamaları etkiler. **Varsayılana dön** ile 9/6/0 → 4/3/2 kuralına dönülür.
  Bu özelliğe geçerken bir kez `python -m app.publish --migrate` çalıştır (Supabase'e yeni sütun ve tablo).
- Takas Yahoo'da geri çekilirse Yönetim sayfasından **İptal**.
- **iPhone ana ekran:** Safari → Paylaş → **Ana Ekrana Ekle**. Simge 🏀, ad "Fantazi Panel". Daha önce eklediysen eskisini sil, yeniden ekle
  (iOS simgeyi eklerken bir kez alır). Ana ekrandan Safari'de açılır: oylama linki ve cihaz bağı aynen çalışır.
- Oylama sonucu Yahoo'daki takası etkilemez, bilgi amaçlıdır.

## Telegram bildirimleri (sadece DÜZGÜN LİG)

Üyeye giden bildirimler: oylama açılınca, bitmesine 3 saat kala (oy vermediyse), bitince ve kendi oyuncusunun sakatlık durumu değişince.

Kurulum (bir kez):
1. Telegram'da **@BotFather**'a `/newbot` yaz, ad ve kullanıcı adı seç. Verdiği anahtarı kimseyle paylaşma.
2. Bilgisayarda `.env` dosyasına ekle: `TELEGRAM_BOT_TOKEN=...` (Render'a ekleme, orada gerekmez). `VOTE_LEAGUE_ID=37808` zaten olmalı.
3. Proje klasöründe çalıştır (Supabase'e iki tablo ekler): `python -m app.publish --migrate`
4. `baslat.bat`'ı yeniden başlat.

Kullanım: her üye kişisel linkiyle **Oylama** sayfasını açar, **Telegram'ı bağla**'ya basar ve bottaki **Başlat**'a dokunur. Kapatmak için bota `/stop`.

- Bildirimleri bilgisayardaki panel gönderir: `baslat.bat` kapalıyken gitmez.
- Oy vermek için site, kişisel linkin açıldığı tarayıcıda açılmalı; Telegram'ın kendi tarayıcısı ayrı cihaz sayılır.

## Canlıya almadan deneme

Dalı ayrı bir klasöre aç ve `dene.bat`'ı çalıştır (asıl panel açık kalabilir, Docker Desktop açık olmalı):

```
git fetch
git worktree add --detach ..\fantasy-dene origin/DAL_ADI
cd ..\fantasy-dene
dene.bat
```

Site `http://localhost:8002`, kişisel panel `http://localhost:8001`. Yerel veritabanının kopyasıyla çalışır; Supabase'e ve asıl veritabanına yazmaz.
Bitince: `git worktree remove --force ..\fantasy-dene` (asıl klasörde).

## Lig ekleme / kaldırma

- **Öne çıkan lig (isteğe bağlı):** Başlangıç sayfasında herkese göstermek istediğin ligleri `.env`'de
  `PUBLISH_FEATURED_LEAGUE_ID=12345,67890` diye yaz (`PUBLISH_LEAGUE_ID`'de de olmalı). Boşsa hiçbir lig gösterilmez.
- **Lig eklemek:** `.env`'deki `PUBLISH_LEAGUE_ID` satırına lig ID'sini virgülle ekle, `baslat.bat`'ı yeniden başlat
  (ya da hemen göndermek için `python -m app.publish`). Render'da bir şey değiştirmek gerekmez; lig bir dakika içinde menüde görünür.
- **Hangi ligler eklenebilir:** Veri senin Yahoo girişinle çekilir. Yahoo, ligin takımlarını ve kadrolarını sana gösteriyorsa
  (üyesi olduğun ligler ve herkese açık ligler) eklenebilir; üyesi olmadığın özel ligler eklenemez.
  Denemek için bilgisayardaki panelde menüden **➕ ID ile lig aç**: kadrolar geliyorsa yayına da gider.
- **Kaldırmak:** ID'yi `PUBLISH_LEAGUE_ID`'den sil, sonra `python -m app.publish --remove LIG_ID` (sitedeki kayıtlarını ve
  ziyaretçi isteğini siler; ziyaretçinin açtığı istenmeyen bir lig için de kullanılır).
- Oyuncu istatistikleri ve geçmiş liglerden bağımsızdır, bir kez gönderilir; her lig için sadece kadro, lig adı ve eşleşmeler gider.
  Bir ligde hata olursa (ör. Yahoo erişim vermedi) diğer ligler gönderilmeye devam eder, hata konsolda `⚠️` ile yazılır.
- `PUBLIC_LEAGUE_ID` (Render) yayın modunu açar; sitede gösterilmez.

## Bilmen gerekenler

- **Uyku:** Render'ın ücretsiz planında site 15 dk ziyaret almazsa uyur; sonraki ilk açılış yaklaşık 1 dakika sürer.
  Sürekli açık olması için Render'da ücretli plana geçmek gerekir.
- **Kendi alan adın (isteğe bağlı):** Render → servis → **Settings → Custom Domains** → alan adını ekle,
  Render'ın verdiği DNS kaydını (CNAME) alan adını aldığın firmanın panelinde gir.
- **Yayındaki sitede:** şifre yok; yazma işleri ziyaretçinin lig isteği (`POST /api/v1/league-requests`), güncelleme isteği ve takas oylaması
  (kişisel link ya da `ADMIN_KEY` ile), gerisi sadece okuma; aynı adresten dakikada 240'tan fazla istek engellenir,
  saatte 10 hatalı yönetici anahtarı denemesinden sonra o adres bir saat kilitlenir.
  Oyuncu geçmişi grafiği, bilgisayardaki panelde veritabanı (`DATABASE_URL`) açıksa gösterilir.
- **Sorun giderme:**
  - Site "Veri henüz yayınlanmadı" diyorsa → bilgisayarda 2. adımı yap, `baslat.bat` açık mı bak.
  - Render loglarında bağlantı hatası → `DATABASE_URL` Session pooler adresi mi, şifre doğru mu?
  - Elle göndermek için: `python -m app.publish`
