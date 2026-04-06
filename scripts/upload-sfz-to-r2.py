#!/usr/bin/env python3
"""
Upload SSO (Sonatina Symphonic Orchestra) samples to Cloudflare R2 bucket 'player-sfz'.

Usage:
    python3 scripts/upload-sfz-to-r2.py /path/to/sso

Uploads the key orchestral instruments (SFZ + WAV samples) to the R2 bucket.
Only uploads instruments that are mapped in the player's GM_SFZ_MAP.
"""

import boto3
import os
import sys
import mimetypes

R2_ENDPOINT = 'https://9601465630766e28b938cf2130d785a5.r2.cloudflarestorage.com'
R2_KEY = '362b6c6f6483f3b0c79e61d44e231a59'
R2_SECRET = '82182a1797dc4267752df8b43cb5785205fb0509ea6703c47a102e1ada0e53e9'
BUCKET = 'player-sfz'

# SSO instrument folders to upload (matching GM_SFZ_MAP in VirtuozoHD.ts)
INSTRUMENTS = {
    # Strings
    'Violin': 'strings/violin-sustain',
    'Viola': 'strings/viola-sustain',
    'Cello': 'strings/cello-sustain',
    'Contrabass': 'strings/contrabass-sustain',
    'Tremolo Strings': 'strings/tremolo-strings',
    'Pizzicato Strings': 'strings/pizzicato-strings',
    'Harp': 'strings/harp',
    # Woodwinds
    'Flute': 'woodwinds/flute',
    'Oboe': 'woodwinds/oboe',
    'English Horn': 'woodwinds/english-horn',
    'Clarinet': 'woodwinds/clarinet',
    'Bassoon': 'woodwinds/bassoon',
    # Brass
    'Trumpet': 'brass/trumpet',
    'Trombone': 'brass/trombone',
    'Tuba': 'brass/tuba',
    'French Horn': 'brass/french-horn',
    # Percussion
    'Timpani': 'percussion/timpani',
}

def find_sfz_files(sso_path):
    """Find all .sfz files in the SSO directory."""
    sfz_files = {}
    for root, dirs, files in os.walk(sso_path):
        for f in files:
            if f.endswith('.sfz'):
                rel = os.path.relpath(os.path.join(root, f), sso_path)
                sfz_files[f.replace('.sfz', '').lower()] = rel
    return sfz_files

def get_content_type(filepath):
    """Get MIME type for a file."""
    if filepath.endswith('.sfz'):
        return 'text/plain'
    if filepath.endswith('.wav'):
        return 'audio/wav'
    if filepath.endswith('.ogg'):
        return 'audio/ogg'
    return mimetypes.guess_type(filepath)[0] or 'application/octet-stream'

def upload_instrument(s3, sso_path, sfz_rel_path, target_prefix):
    """Upload an SFZ file and all its referenced samples."""
    sfz_full = os.path.join(sso_path, sfz_rel_path)
    sfz_dir = os.path.dirname(sfz_full)

    # Upload the SFZ file
    target_sfz = f'{target_prefix}.sfz'
    print(f'  Uploading {target_sfz}')
    s3.upload_file(sfz_full, BUCKET, target_sfz,
                   ExtraArgs={'ContentType': 'text/plain'})

    # Parse sample references
    samples = set()
    with open(sfz_full, 'r') as f:
        for line in f:
            line = line.strip()
            if line.startswith('sample='):
                sample_path = line.split('=', 1)[1].strip().replace('\\', '/')
                samples.add(sample_path)

    # Upload each sample
    uploaded = 0
    for sample in sorted(samples):
        sample_full = os.path.normpath(os.path.join(sfz_dir, sample))
        if not os.path.exists(sample_full):
            print(f'    MISSING: {sample}')
            continue

        # Normalize the target key: resolve ../,  replace # with _sharp
        normalized_sample = sample.replace('\\', '/').replace('#', '_sharp')
        # Remove ../ components
        parts = [p for p in normalized_sample.split('/') if p != '..']
        normalized_sample = '/'.join(parts)
        target_sample = f'{os.path.dirname(target_prefix)}/{normalized_sample}'
        size_kb = os.path.getsize(sample_full) // 1024
        print(f'    {normalized_sample} ({size_kb} KB)')

        try:
            s3.upload_file(sample_full, BUCKET, target_sample,
                           ExtraArgs={'ContentType': get_content_type(sample_full)})
            uploaded += 1
        except Exception as e:
            print(f'    UPLOAD ERROR: {e}')

    return uploaded

def main():
    if len(sys.argv) < 2:
        print(f'Usage: {sys.argv[0]} /path/to/sso')
        sys.exit(1)

    sso_path = sys.argv[1]
    if not os.path.isdir(sso_path):
        print(f'Error: {sso_path} is not a directory')
        sys.exit(1)

    s3 = boto3.client('s3',
        endpoint_url=R2_ENDPOINT,
        aws_access_key_id=R2_KEY,
        aws_secret_access_key=R2_SECRET,
        region_name='auto'
    )

    # Find all SFZ files in SSO
    sfz_files = find_sfz_files(sso_path)
    print(f'Found {len(sfz_files)} SFZ files in SSO')

    total_samples = 0
    for name, target_prefix in INSTRUMENTS.items():
        # Try to find the matching SFZ
        key = name.lower().replace(' ', '-')
        matches = [v for k, v in sfz_files.items() if key in k or k in key]

        if not matches:
            # Try partial match
            words = name.lower().split()
            matches = [v for k, v in sfz_files.items()
                      if any(w in k for w in words)]

        if matches:
            sfz_rel = matches[0]
            print(f'\n{name} → {sfz_rel}')
            count = upload_instrument(s3, sso_path, sfz_rel, target_prefix)
            total_samples += count
        else:
            print(f'\n{name} → NOT FOUND in SSO')

    print(f'\n=== Done: uploaded {total_samples} samples ===')

if __name__ == '__main__':
    main()
