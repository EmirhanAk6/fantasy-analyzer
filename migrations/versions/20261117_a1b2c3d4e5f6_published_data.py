"""published_data: yayındaki site için hazır veri

Revision ID: a1b2c3d4e5f6
Revises: 0cc15dbff5c2
Create Date: 2026-11-17 13:30:00
"""
from alembic import op
import sqlalchemy as sa
from sqlalchemy.dialects import postgresql

revision = 'a1b2c3d4e5f6'
down_revision = '0cc15dbff5c2'
branch_labels = None
depends_on = None


def upgrade():
    op.create_table('published_data',
    sa.Column('league_id', sa.String(length=32), nullable=False),
    sa.Column('key', sa.String(length=64), nullable=False),
    sa.Column('content_hash', sa.String(length=64), nullable=False),
    sa.Column('data', sa.JSON().with_variant(postgresql.JSONB(astext_type=sa.Text()), 'postgresql'), nullable=False),
    sa.Column('updated_at', sa.DateTime(timezone=True), server_default=sa.text('now()'), nullable=False),
    sa.PrimaryKeyConstraint('league_id', 'key')
    )


def downgrade():
    op.drop_table('published_data')
