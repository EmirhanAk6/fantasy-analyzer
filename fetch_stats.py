from datetime import datetime
from nba_api.stats.endpoints import leaguedashplayerstats
import pandas as pd

def get_current_nba_season():
    """Bulunduğumuz tarihe göre güncel NBA sezon stringini (ör. '2026-27') üretir."""
    now = datetime.now()
    # NBA yeni sezonu her yıl Ekim (10.) ayda başlar
    if now.month >= 10:
        start_year = now.year
        end_year = str(now.year + 1)[2:]
    else:
        start_year = now.year - 1
        end_year = str(now.year)[2:]
    return f"{start_year}-{end_year}"

def fetch_current_nba_stats():
    current_season = get_current_nba_season()
    print(f"Güncel NBA Sezonu ({current_season}) verileri çekiliyor...")
    
    # Güncel sezonun oyuncu ortalamalarını çeker
    player_stats = leaguedashplayerstats.LeagueDashPlayerStats(
        season=current_season,
        per_mode_detailed='PerGame'
    )
    
    df = player_stats.get_data_frames()[0]
    
    # 9 Fantazi kategorisi ve temel alanlar
    columns = [
        'PLAYER_NAME', 'TEAM_ABBREVIATION', 'GP', 'MIN',
        'PTS', 'REB', 'AST', 'STL', 'BLK', 'FG3M', 
        'FG_PCT', 'FT_PCT', 'TOV'
    ]
    
    filtered_df = df[columns]
    # Maç başı en az 15 dakika süre alan aktif oyuncular
    active_players = filtered_df[filtered_df['MIN'] >= 15].copy()
    
    return active_players, current_season

if __name__ == '__main__':
    stats, season_name = fetch_current_nba_stats()
    print(f"\n--- {season_name} Sezonu Sayı Liderleri (İlk 5) ---")
    print(stats.sort_values(by='PTS', ascending=False).head(5).to_string(index=False))