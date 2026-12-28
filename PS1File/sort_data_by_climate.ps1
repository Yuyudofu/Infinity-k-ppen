$ErrorActionPreference = 'Stop'

$path = Join-Path (Get-Location) 'Assets\Data\Data_with_climate_augmented.csv'
$rows = @(Import-Csv -LiteralPath $path)
$order = @('Af', 'Am', 'Aw', 'BW', 'BS', 'Cw', 'Cs', 'Cfa', 'Cfb', 'Dw', 'Df', 'ET', 'EF')
$rank = @{}
for ($i = 0; $i -lt $order.Count; $i++) { $rank[$order[$i]] = $i }

$sorted = @(
    $rows | ForEach-Object {
        $row = $_
        [pscustomobject]@{
            Rank = $rank[$row.気候区分]
            OriginalIndex = [array]::IndexOf($rows, $row)
            Row = $row
        }
    } | Sort-Object Rank, OriginalIndex | ForEach-Object { $_.Row }
)

$csv = $sorted | ConvertTo-Csv -NoTypeInformation
[System.IO.File]::WriteAllLines($path, $csv, [System.Text.UTF8Encoding]::new($true))

[pscustomobject]@{
    Path = $path
    Rows = $sorted.Count
    FirstClass = $sorted[0].気候区分
    LastClass = $sorted[-1].気候区分
}
