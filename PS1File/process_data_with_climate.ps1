$ErrorActionPreference = 'Stop'

$inputPath = Join-Path (Get-Location) 'Assets\Data\Data.csv'
$outputPath = Join-Path (Get-Location) 'Assets\Data\Data_with_climate.csv'
$rows = Import-Csv -LiteralPath $inputPath
$invariant = [Globalization.CultureInfo]::InvariantCulture

$tempFields = @(
    '平均気温1月', '平均気温2月', '平均気温3月', '平均気温4月',
    '平均気温5月', '平均気温6月', '平均気温7月', '平均気温8月',
    '平均気温9月', '平均気温10月', '平均気温11月', '平均気温12月'
)
$precipFields = @(
    '平均降水量1月', '平均降水量2月', '平均降水量3月', '平均降水量4月',
    '平均降水量5月', '平均降水量6月', '平均降水量7月', '平均降水量8月',
    '平均降水量9月', '平均降水量10月', '平均降水量11月', '平均降水量12月'
)

function Parse-Number($value) {
    $text = ([string]$value).Trim()
    if ($text -eq '') { return $null }
    $number = 0.0
    if (-not [double]::TryParse($text, [Globalization.NumberStyles]::Float, $invariant, [ref]$number)) {
        return $null
    }
    if ($number -eq -99.9) { return $null }
    return $number
}

function Format-OneDecimal([double]$value) {
    return $value.ToString('0.0', $invariant)
}

function Get-SeasonPattern($precips, $summerIndices, $winterIndices, [double]$pmin, [double]$pmax) {
    $summerMax = ($summerIndices | ForEach-Object { $precips[$_] } | Measure-Object -Maximum).Maximum
    $winterMax = ($winterIndices | ForEach-Object { $precips[$_] } | Measure-Object -Maximum).Maximum

    # Rule.md: summer wettest month => w (dry winter); winter wettest month => s (dry summer).
    if ($summerMax -gt $winterMax -and (10 * $pmin) -le $pmax) { return 'w' }
    if ($winterMax -gt $summerMax -and (3 * $pmin) -le $pmax -and $pmin -lt 30) { return 's' }
    return 'f'
}

function Get-ClimateClass($temperatures, $precips) {
    $tmax = ($temperatures | Measure-Object -Maximum).Maximum
    $tmin = ($temperatures | Measure-Object -Minimum).Minimum
    $tave = (($temperatures | Measure-Object -Average).Average)
    $pmax = ($precips | Measure-Object -Maximum).Maximum
    $pmin = ($precips | Measure-Object -Minimum).Minimum
    $psum = (($precips | Measure-Object -Sum).Sum)

    # Rule.md uses T1/T7 to choose the seasons. T1=T7 is undefined there;
    # the caller handles it as northern hemisphere for deterministic output.
    $t1 = $temperatures[0]
    $t7 = $temperatures[6]
    if ($t1 -lt $t7) {
        $summer = @(4, 5, 6, 7, 8, 9)       # X: May-October
        $winter = @(10, 11, 0, 1, 2, 3)     # Y: November-April
    } elseif ($t1 -gt $t7) {
        $summer = @(10, 11, 0, 1, 2, 3)     # Y: November-April
        $winter = @(4, 5, 6, 7, 8, 9)       # X: May-October
    } else {
        $summer = @(4, 5, 6, 7, 8, 9)
        $winter = @(10, 11, 0, 1, 2, 3)
    }

    $pattern = Get-SeasonPattern $precips $summer $winter $pmin $pmax
    if ($pattern -eq 'f') {
        $r = 20 * ($tave + 7)
    } elseif ($pattern -eq 'w') {
        $r = 20 * ($tave + 14)
    } else {
        $r = 20 * $tave
    }

    if ($psum -lt $r) {
        if ($psum -lt ($r / 2)) { return 'BW' }
        return 'BS'
    }

    if ($tmax -lt 10) {
        if ($tmax -ge 0) { return 'ET' }
        return 'EF'
    }

    if ($tmin -ge 18) {
        if ($pmin -ge 60) { return 'Af' }
        $amThreshold = 100 - (0.04 * $psum)
        if ($amThreshold -lt $pmin -and $pmin -lt 60) { return 'Am' }
        if ($pmin -lt 60 -and $pmin -le $amThreshold) { return 'Aw' }
    }

    if ($tmax -ge 10 -and $tmin -ge -3 -and $tmin -lt 18) {
        if ($pattern -eq 'w') { return 'Cw' }
        if ($pattern -eq 's') { return 'Cs' }
        if ($tmax -ge 22) { return 'Cfa' }
        return 'Cfb'
    }

    if ($tmax -ge 10 -and $tmin -lt -3) {
        if ($pattern -eq 'w') { return 'Dw' }
        return 'Df'
    }

    return $null
}

$outputRows = [System.Collections.Generic.List[object]]::new()
$removedRows = 0
$equalT1T7Rows = 0
$classCounts = @{}

foreach ($row in $rows) {
    $temperatures = [System.Collections.Generic.List[double]]::new()
    $precips = [System.Collections.Generic.List[double]]::new()
    $hasMissing = [string]::IsNullOrWhiteSpace([string]$row.地名) -or [string]::IsNullOrWhiteSpace([string]$row.国名)

    foreach ($field in $tempFields) {
        $value = Parse-Number $row.$field
        if ($null -eq $value) { $hasMissing = $true } else { $temperatures.Add([double]$value) }
    }
    foreach ($field in $precipFields) {
        $value = Parse-Number $row.$field
        if ($null -eq $value) { $hasMissing = $true } else { $precips.Add([double]$value) }
    }

    if ($hasMissing) {
        $removedRows++
        continue
    }

    if ($temperatures[0] -eq $temperatures[6]) { $equalT1T7Rows++ }
    $tave = ($temperatures | Measure-Object -Average).Average
    $psum = ($precips | Measure-Object -Sum).Sum
    $class = Get-ClimateClass $temperatures.ToArray() $precips.ToArray()
    if ($null -eq $class) { throw "気候区分を判定できない行があります: $($row.地名)" }

    $record = [ordered]@{}
    foreach ($property in $row.psobject.Properties) {
        $record[$property.Name] = $property.Value
    }
    $record['年平均気温'] = Format-OneDecimal $tave
    $record['年合計降水量'] = Format-OneDecimal $psum
    $record['気候区分'] = $class
    $outputRows.Add([pscustomobject]$record)

    if ($classCounts.ContainsKey($class)) { $classCounts[$class]++ } else { $classCounts[$class] = 1 }
}

$csv = $outputRows | ConvertTo-Csv -NoTypeInformation
[System.IO.File]::WriteAllLines($outputPath, $csv, [System.Text.UTF8Encoding]::new($true))

[pscustomobject]@{
    OutputPath = $outputPath
    InputRows = $rows.Count
    OutputRows = $outputRows.Count
    RemovedRowsWithMissing = $removedRows
    T1EqualsT7RowsHandledAsNorthern = $equalT1T7Rows
    ClimateClassCounts = (($classCounts.GetEnumerator() | Sort-Object Name | ForEach-Object { "$($_.Name)=$($_.Value)" }) -join ', ')
}
