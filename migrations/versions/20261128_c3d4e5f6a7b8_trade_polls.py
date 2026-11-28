"""trade_polls, poll_votes, league_managers: takas oylaması

Revision ID: c3d4e5f6a7b8
Revises: b7c8d9e0f1a2
Create Date: 2026-11-28 18:30:00
"""
from alembic import op
import sqlalchemy as sa
from sqlalchemy.dialects import postgresql

revision = 'c3d4e5f6a7b8'
down_revision = 'b7c8d9e0f1a2'
branch_labels = None
depends_on = None

JSON = sa.JSON().with_variant(postgresql.JSONB(astext_type=sa.Text()), 'postgresql')


def upgrade():
    op.create_table('league_managers',
    sa.Column('id', sa.Integer(), autoincrement=True, nullable=False),
    sa.Column('league_id', sa.String(length=32), nullable=False),
    sa.Column('team_key', sa.String(length=64), nullable=False),
    sa.Column('team_name', sa.String(length=200), nullable=False),
    sa.Column('display_name', sa.String(length=100), nullable=True),
    sa.Column('token_hash', sa.String(length=64), nullable=False),
    sa.Column('created_at', sa.DateTime(timezone=True), server_default=sa.text('now()'), nullable=False),
    sa.Column('updated_at', sa.DateTime(timezone=True), server_default=sa.text('now()'), nullable=False),
    sa.PrimaryKeyConstraint('id'),
    sa.UniqueConstraint('league_id', 'team_key'),
    sa.UniqueConstraint('token_hash')
    )
    op.create_index(op.f('ix_league_managers_league_id'), 'league_managers', ['league_id'], unique=False)
    op.create_table('trade_polls',
    sa.Column('id', sa.Integer(), autoincrement=True, nullable=False),
    sa.Column('league_id', sa.String(length=32), nullable=False),
    sa.Column('team_a', sa.String(length=64), nullable=False),
    sa.Column('team_a_name', sa.String(length=200), nullable=False),
    sa.Column('team_b', sa.String(length=64), nullable=False),
    sa.Column('team_b_name', sa.String(length=200), nullable=False),
    sa.Column('players_a', JSON, nullable=False),
    sa.Column('players_b', JSON, nullable=False),
    sa.Column('voters', JSON, nullable=False),
    sa.Column('snapshot', JSON, nullable=False),
    sa.Column('required_approvals', sa.Integer(), nullable=False),
    sa.Column('status', sa.String(length=16), nullable=False),
    sa.Column('opens_at', sa.DateTime(timezone=True), server_default=sa.text('now()'), nullable=False),
    sa.Column('closes_at', sa.DateTime(timezone=True), nullable=False),
    sa.Column('closed_at', sa.DateTime(timezone=True), nullable=True),
    sa.PrimaryKeyConstraint('id')
    )
    op.create_index(op.f('ix_trade_polls_league_id'), 'trade_polls', ['league_id'], unique=False)
    op.create_index(op.f('ix_trade_polls_status'), 'trade_polls', ['status'], unique=False)
    op.create_table('poll_votes',
    sa.Column('poll_id', sa.Integer(), nullable=False),
    sa.Column('team_key', sa.String(length=64), nullable=False),
    sa.Column('vote', sa.String(length=8), nullable=False),
    sa.Column('reason', sa.String(length=300), nullable=True),
    sa.Column('created_at', sa.DateTime(timezone=True), server_default=sa.text('now()'), nullable=False),
    sa.ForeignKeyConstraint(['poll_id'], ['trade_polls.id'], ondelete='CASCADE'),
    sa.PrimaryKeyConstraint('poll_id', 'team_key')
    )


def downgrade():
    op.drop_table('poll_votes')
    op.drop_index(op.f('ix_trade_polls_status'), table_name='trade_polls')
    op.drop_index(op.f('ix_trade_polls_league_id'), table_name='trade_polls')
    op.drop_table('trade_polls')
    op.drop_index(op.f('ix_league_managers_league_id'), table_name='league_managers')
    op.drop_table('league_managers')
