$ErrorActionPreference = 'Stop'

$tempPath = 'C:\Users\ryury\Downloads\wmo_normals_9120_TAVG_min24.csv'
$precipPath = 'C:\Users\ryury\Downloads\wmo_normals_9120_PRCP_min24.csv'
$outputPath = Join-Path (Get-Location) 'wmo_normals_9120_summary.csv'

$tempRows = Import-Csv -LiteralPath $tempPath
$precipRows = Import-Csv -LiteralPath $precipPath
$invariant = [Globalization.CultureInfo]::InvariantCulture

function Trim-Value($value) {
    if ($null -eq $value) { return '' }
    return ([string]$value).Trim()
}

function Get-StationKey($row) {
    $id = Trim-Value $row.ID
    $latitude = Trim-Value $row.Latitude
    $longitude = Trim-Value $row.Longitude
    $elevation = Trim-Value $row.Elevation
    $country = Trim-Value $row.Country
    $station = Trim-Value $row.'Station '

    if ($id -eq '' -or $id -eq '99999999') {
        return "$latitude|$longitude|$elevation|$country|$station"
    }

    return "$id|$latitude|$longitude|$elevation|$country|$station"
}

function Format-OneDecimal($value) {
    $text = Trim-Value $value
    if ($text -eq '') { return '' }
    return ([double]::Parse($text, $invariant)).ToString('0.0', $invariant)
}

$precipByStation = @{}
foreach ($row in $precipRows) {
    $precipByStation[(Get-StationKey $row)] = $row
}

$outputRows = [System.Collections.Generic.List[object]]::new()
$annualOver1000Count = 0
$monthFields = @('Jan ', 'Feb ', 'Mar ', 'Apr ', 'May ', 'Jun ', 'Jul ', 'Aug ', 'Sep ', 'Oct ', 'Nov ', 'Dec ')
$monthLabels = @('1月', '2月', '3月', '4月', '5月', '6月', '7月', '8月', '9月', '10月', '11月', '12月')

foreach ($tempRow in $tempRows) {
    $key = Get-StationKey $tempRow
    if (-not $precipByStation.ContainsKey($key)) { continue }

    $precipRow = $precipByStation[$key]
    if ([double]::Parse((Trim-Value $precipRow.Annual), $invariant) -gt 1000) {
        $annualOver1000Count++
    }

    $record = [ordered]@{
        '地名' = Trim-Value $tempRow.'Station '
        '国名' = Trim-Value $tempRow.Country
    }

    for ($i = 0; $i -lt $monthFields.Count; $i++) {
        $record["平均気温$($monthLabels[$i])"] = Format-OneDecimal $tempRow.($monthFields[$i])
    }
    for ($i = 0; $i -lt $monthFields.Count; $i++) {
        $record["平均降水量$($monthLabels[$i])"] = Format-OneDecimal $precipRow.($monthFields[$i])
    }

    $outputRows.Add([pscustomobject]$record)
}

$csv = $outputRows | ConvertTo-Csv -NoTypeInformation
[System.IO.File]::WriteAllLines($outputPath, $csv, [System.Text.UTF8Encoding]::new($true))

[pscustomobject]@{
    OutputPath = $outputPath
    OutputRows = $outputRows.Count
    AnnualPrecipitationOver1000 = $annualOver1000Count
}
