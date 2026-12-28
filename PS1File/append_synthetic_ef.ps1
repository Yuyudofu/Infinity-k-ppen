$ErrorActionPreference = 'Stop'

$inputPath = Join-Path (Get-Location) 'Assets\Data\Data_with_climate.csv'
$outputPath = Join-Path (Get-Location) 'Assets\Data\Data_with_climate_augmented.csv'
$baseRows = @(Import-Csv -LiteralPath $inputPath)
$invariant = [Globalization.CultureInfo]::InvariantCulture

$syntheticRows = [System.Collections.Generic.List[object]]::new()
for ($i = 1; $i -le 50; $i++) {
    $record = [ordered]@{
        '地名' = 'Synthetic Data'
        '国名' = 'NekoKawaii'
    }

    $temperatures = [System.Collections.Generic.List[double]]::new()
    $precipitations = [System.Collections.Generic.List[double]]::new()
    for ($month = 1; $month -le 12; $month++) {
        # Vary each row while keeping every monthly mean below 0 °C.
        $temperature = -12.0 + (0.1 * (($i * 13 + $month * 3) % 50))
        # Keep the annual total in the requested 10–180 mm range.
        $basePrecipitation = 5.0 + (($i * 3) % 6)
        $precipitation = $basePrecipitation + (($i * 11 + $month * 7) % 5)
        $temperatures.Add($temperature)
        $precipitations.Add($precipitation)
        $record["平均気温${month}月"] = $temperature.ToString('0.0', $invariant)
    }
    for ($month = 1; $month -le 12; $month++) {
        $record["平均降水量${month}月"] = $precipitations[$month - 1].ToString('0.0', $invariant)
    }

    $record['年平均気温'] = (($temperatures | Measure-Object -Average).Average).ToString('0.0', $invariant)
    $record['年合計降水量'] = (($precipitations | Measure-Object -Sum).Sum).ToString('0.0', $invariant)
    $record['気候区分'] = 'EF'
    $syntheticRows.Add([pscustomobject]$record)
}

$allRows = $baseRows + $syntheticRows
$csv = $allRows | ConvertTo-Csv -NoTypeInformation
[System.IO.File]::WriteAllLines($outputPath, $csv, [System.Text.UTF8Encoding]::new($true))

[pscustomobject]@{
    OutputPath = $outputPath
    OriginalRows = $baseRows.Count
    SyntheticRows = $syntheticRows.Count
    OutputRows = $allRows.Count
}
