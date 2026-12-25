"""Deneme modu: canlı veritabanına yazılamaz, ayarlar asıl klasörden bir kez kopyalanır."""
import pytest

from app import dene


def test_trial_database_is_a_local_copy():
    assert dene.trial_url("postgresql://u:p@127.0.0.1:15432/fantazi").database == "fantazi_dene"
    for url in ("postgresql://u:p@db.supabase.com:5432/postgres", "postgresql://u:p@localhost/fantazi_dene"):
        with pytest.raises(RuntimeError):
            dene.trial_url(url)


def test_env_replaces_the_live_target(monkeypatch):
    monkeypatch.setenv("PUBLISH_DATABASE_URL", "postgresql://u:p@db.supabase.com/postgres")
    monkeypatch.setenv("PUBLIC_LEAGUE_ID", "1")
    panel, site = dene.trial_env(dene.trial_url("postgresql://u:p@localhost:15432/fantazi"), "37808")
    for env in (panel, site):
        assert env["PUBLISH_DATABASE_URL"] == env["DATABASE_URL"] == "postgresql+psycopg://u:p@localhost:15432/fantazi_dene"
    assert "PUBLIC_LEAGUE_ID" not in panel and site["PUBLIC_LEAGUE_ID"] == "37808"


def test_settings_are_copied_once(tmp_path):
    source, target = tmp_path / "asil", tmp_path / "deneme"
    source.mkdir(), target.mkdir()
    (source / ".env").write_text("A=1")
    (source / "yahoo_cookies.json").write_text("{}")
    (target / "yahoo_cookies.json").write_text("[]")
    assert dene.copy_settings(source, target) == [".env"]
    assert (target / "yahoo_cookies.json").read_text() == "[]"
    assert dene.copy_settings(source, source) == []
